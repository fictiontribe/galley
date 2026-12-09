/**
 * "Host the editor online": the decisions behind the screens, kept pure so
 * they can be tested without a browser — which steps the guided flow has for
 * a host, what the request says, the cost and health in plain words, which
 * keys may be offered, and when a plan is too old to use. Copy follows
 * brand/voice.md: "access key", "the three names", "address" — never token,
 * container, volume or DNS record without the plain words first.
 */
import type {
  CostEstimate,
  EditorHostAccount,
  EditorHostInfo,
  HandoverChoice,
  HostedEditorHealth,
  HostedEditorRemoval,
  HostedEditorRequest,
  HostedEditorStatus,
  HostedResource,
} from "@galley/core/hosting/types";
import { checkAddress, checkEditorName, deriveAddresses, MAX_EDITOR_NAME, normalizeAddress, type AddressField, type AddressProblem, type EditorNameProblem } from "@galley/core/hosting/addresses";
import type { Job, SecretName, SecretStatus } from "@galley/core/types";
import { currencyText, dateText, joinWords } from "@/lib/format";
import { currentIntl, message, type Descriptor } from "@/lib/intl";

// ─────────────────────────────────────────────────────────────── steps

export type FlowStep = "where" | "connect" | "choices" | "handover" | "review" | "creating" | "pending" | "done" | "failed";

/** The steps a person answers, in order, for a host. A host that needs no key has no "connect". */
export function questionSteps(host: Pick<EditorHostInfo, "credentials"> | null | undefined): FlowStep[] {
  return ["where", ...(host && host.credentials.length > 0 ? (["connect"] as const) : []), "choices", "handover", "review"];
}

export function nextStep(step: FlowStep, host: Pick<EditorHostInfo, "credentials"> | null | undefined): FlowStep {
  const steps = questionSteps(host);
  const at = steps.indexOf(step);
  return at >= 0 && at < steps.length - 1 ? steps[at + 1]! : step;
}

export function previousStep(step: FlowStep, host: Pick<EditorHostInfo, "credentials"> | null | undefined): FlowStep {
  const steps = questionSteps(host);
  const at = steps.indexOf(step);
  return at > 0 ? steps[at - 1]! : step;
}

/** "Step 2 of 5", or null once the questions are over. */
export function stepLabel(step: FlowStep, host: Pick<EditorHostInfo, "credentials"> | null | undefined): string | null {
  const steps = questionSteps(host);
  const at = steps.indexOf(step);
  if (at < 0) return null;
  // i18n: Eyebrow above each question of the dialog “Host the editor online”. {step} is this question's number, {steps} how many there are.
  return currentIntl().formatMessage({ id: "exx4bncc", defaultMessage: "Step {step} of {steps}" }, { step: at + 1, steps: steps.length });
}

// ─────────────────────────────────────────────────────────────── the answers

export interface FlowDraft {
  host: string | null;
  account: string;
  name: string;
  address: string;
  /** Empty: derived from the address. */
  previewAddress: string;
  liveAddress: string;
  options: Record<string, string>;
  handover: HandoverChoice;
}

export function emptyDraft(suggestedName = ""): FlowDraft {
  // Keys are never handed over unless each one is ticked on purpose.
  return { host: null, account: "", name: suggestedName, address: "", previewAddress: "", liveAddress: "", options: {}, handover: { repository: true, identity: true, liveAddress: true, keys: [] } };
}

/** Each of the host's choices at its default, keeping what was already chosen for it. */
export function withDefaultOptions(options: Record<string, string>, host: Pick<EditorHostInfo, "options">, account: EditorHostAccount | null): Record<string, string> {
  const next: Record<string, string> = {};
  for (const option of host.options) next[option.key] = option.choices.some((choice) => choice.value === options[option.key]) ? options[option.key]! : option.default;
  const regions = account?.regions ?? [];
  // The contract names no default place; the host lists its first choice first.
  if (regions.length > 0) next.region = regions.some((region) => region.id === options.region) ? options.region! : regions[0]!.id;
  return next;
}

/** The account to use: the one chosen, else the only one there is. */
export function chosenAccount(draft: Pick<FlowDraft, "account">, account: EditorHostAccount | null): string {
  if (!account || account.accounts.length === 0) return draft.account;
  if (account.accounts.some((entry) => entry.id === draft.account)) return draft.account;
  return account.accounts.length === 1 ? account.accounts[0]!.id : "";
}

/** The three names as they will be, or null while the address isn't a usable name yet. */
export function threeNames(draft: Pick<FlowDraft, "address" | "previewAddress" | "liveAddress">): { editor: string; preview: string; live: string } | null {
  if (checkAddress(draft.address)) return null;
  const derived = deriveAddresses(draft.address);
  const preview = draft.previewAddress.trim() ? normalizeAddress(draft.previewAddress) : derived?.preview;
  const live = draft.liveAddress.trim() ? normalizeAddress(draft.liveAddress) : derived?.live;
  return preview && live ? { editor: normalizeAddress(draft.address), preview, live } : null;
}

/** Names on the person's own domains, to pick instead of typing. */
export function suggestedAddresses(account: EditorHostAccount | null): string[] {
  return (account?.domains ?? []).slice(0, 4).map((domain) => `cms.${domain.name}`);
}

export interface ChoiceProblems {
  address?: string;
  preview?: string;
  live?: string;
  name?: string;
  account?: string;
}

/** What is wrong with one of the three addresses (core's code), said under its field. */
export function addressProblemText(problem: AddressProblem, field: AddressField): string {
  const intl = currentIntl();
  switch (problem.code) {
    case "missing":
      return intl.formatMessage(
        // i18n: Error under an address field in the dialog “Host the editor online” when it is empty. The live comparison is the hosted editor's third address, for comparing changes with the live site.
        { id: "j2or2x0x", defaultMessage: "{field, select, preview {The preview's address is missing. Type a name like cms.example.com.} live {The live comparison's address is missing. Type a name like cms.example.com.} other {The editor's address is missing. Type a name like cms.example.com.}}" },
        { field },
      );
    case "scheme":
      return intl.formatMessage(
        // i18n: Error under an address field in the dialog “Host the editor online” when it was typed with a scheme. {scheme} is what was typed before “//” (“https:”). The live comparison is the hosted editor's third address.
        { id: "cwnfb9e3", defaultMessage: "{field, select, preview {The preview's address should be just the name, without “{scheme}//” — like cms.example.com.} live {The live comparison's address should be just the name, without “{scheme}//” — like cms.example.com.} other {The editor's address should be just the name, without “{scheme}//” — like cms.example.com.}}" },
        { field, scheme: problem.scheme },
      );
    case "wildcard":
      return intl.formatMessage(
        // i18n: Error under an address field in the dialog “Host the editor online” when it was typed with “*”. The live comparison is the hosted editor's third address.
        { id: "y2uuzwa6", defaultMessage: "{field, select, preview {The preview's address can't be a wildcard. Type one name, like cms.example.com.} live {The live comparison's address can't be a wildcard. Type one name, like cms.example.com.} other {The editor's address can't be a wildcard. Type one name, like cms.example.com.}}" },
        { field },
      );
    case "path":
      return intl.formatMessage(
        // i18n: Error under an address field in the dialog “Host the editor online” when it was typed with a path after the name. The live comparison is the hosted editor's third address.
        { id: "jgdgq21d", defaultMessage: "{field, select, preview {The preview's address should be just the name, without a path — like cms.example.com.} live {The live comparison's address should be just the name, without a path — like cms.example.com.} other {The editor's address should be just the name, without a path — like cms.example.com.}}" },
        { field },
      );
    case "ip":
      return intl.formatMessage(
        // i18n: Error under an address field in the dialog “Host the editor online” when it was typed as an IP address. The live comparison is the hosted editor's third address.
        { id: "qeb7nb1f", defaultMessage: "{field, select, preview {The preview's address should be a name, not an IP address: HTTPS needs a name, like cms.example.com.} live {The live comparison's address should be a name, not an IP address: HTTPS needs a name, like cms.example.com.} other {The editor's address should be a name, not an IP address: HTTPS needs a name, like cms.example.com.}}" },
        { field },
      );
    case "port":
      return intl.formatMessage(
        // i18n: Error under an address field in the dialog “Host the editor online” when it was typed with a port (“:8443”). The live comparison is the hosted editor's third address.
        { id: "lpzm6x8r", defaultMessage: "{field, select, preview {The preview's address should be just the name, without a port — like cms.example.com.} live {The live comparison's address should be just the name, without a port — like cms.example.com.} other {The editor's address should be just the name, without a port — like cms.example.com.}}" },
        { field },
      );
    case "too-long":
      return intl.formatMessage(
        // i18n: Error under an address field in the dialog “Host the editor online” when it is longer than a domain name may be. The live comparison is the hosted editor's third address.
        { id: "dwrqvi15", defaultMessage: "{field, select, preview {The preview's address is too long for a domain name.} live {The live comparison's address is too long for a domain name.} other {The editor's address is too long for a domain name.}}" },
        { field },
      );
    case "characters":
      return intl.formatMessage(
        // i18n: Error under an address field in the dialog “Host the editor online” when it has characters a domain name can't have. The live comparison is the hosted editor's third address.
        { id: "d37e3uxj", defaultMessage: "{field, select, preview {The preview's address can only use letters, digits, dashes and dots, like cms.example.com.} live {The live comparison's address can only use letters, digits, dashes and dots, like cms.example.com.} other {The editor's address can only use letters, digits, dashes and dots, like cms.example.com.}}" },
        { field },
      );
    case "no-domain":
      return intl.formatMessage(
        // i18n: Error under an address field in the dialog “Host the editor online” when it is one word with no domain (“intranet”). The live comparison is the hosted editor's third address.
        { id: "eihm6ffy", defaultMessage: "{field, select, preview {The preview's address needs a domain, like cms.example.com.} live {The live comparison's address needs a domain, like cms.example.com.} other {The editor's address needs a domain, like cms.example.com.}}" },
        { field },
      );
  }
}

/** What is wrong with the short name (core's code), said under its field. */
export function editorNameText(problem: EditorNameProblem): string {
  const intl = currentIntl();
  if (problem === "missing") {
    // i18n: Error under the field “Short name” in the dialog “Host the editor online” when it is empty: the name everything created on the host carries. Keep “acme-editor” as it is.
    return intl.formatMessage({ id: "ljzl66w6", defaultMessage: "Give the editor a short name, like “acme-editor”." });
  }
  if (problem === "too-long") {
    // i18n: Error under the field “Short name” in the dialog “Host the editor online” when it is too long. {limit} is a number of characters.
    return intl.formatMessage({ id: "zuukxfip", defaultMessage: "Keep the name to {limit, plural, one {# character} other {# characters}} or fewer." }, { limit: MAX_EDITOR_NAME });
  }
  // i18n: Error under the field “Short name” in the dialog “Host the editor online” when it has characters it can't have. Keep “acme-editor” as it is.
  return intl.formatMessage({ id: "e7agajfj", defaultMessage: "Use lowercase letters, digits and single dashes, starting with a letter and ending with a letter or digit — like “acme-editor”." });
}

/** What stops the address-and-choices step, field by field. Empty when it can go on. */
export function choiceProblems(draft: FlowDraft, account: EditorHostAccount | null): ChoiceProblems {
  const problems: ChoiceProblems = {};
  const address = checkAddress(draft.address);
  if (address) problems.address = addressProblemText(address, "editor");
  if (draft.previewAddress.trim()) {
    const preview = checkAddress(draft.previewAddress);
    if (preview) problems.preview = addressProblemText(preview, "preview");
  }
  if (draft.liveAddress.trim()) {
    const live = checkAddress(draft.liveAddress);
    if (live) problems.live = addressProblemText(live, "live");
  }
  if (!address && !problems.preview && !problems.live) {
    const names = threeNames(draft);
    if (!names) {
      problems.preview = currentIntl().formatMessage(
        /* i18n: Error under the field “The preview’s name” in the dialog “Host the editor online”, when the editor's address
           (like cms.example.com) can't give the other two names. “Change these names” is the fold the fields are in: use its words.
           The live comparison is the hosted editor's third address, for comparing changes with the live site. */
        { id: "mwrc4qc9", defaultMessage: "No preview or live comparison name can be made from this address. Open “Change these names” and type them." },
      );
    } else if (new Set([names.editor, names.preview, names.live]).size < 3) {
      problems.preview = currentIntl().formatMessage(
        /* i18n: Error under the field “The preview’s name” in the dialog “Host the editor online”, when two of the three
           addresses are the same. The editor is the app; the live comparison is the hosted editor's third address. */
        { id: "plpn5rvz", defaultMessage: "The editor, the preview and the live comparison each need a name of their own." },
      );
    }
  }
  const name = checkEditorName(draft.name.trim());
  if (name) problems.name = editorNameText(name);
  if (account && account.accounts.length > 1 && !chosenAccount(draft, account)) {
    problems.account = currentIntl().formatMessage(
      // i18n: Error under the Account menu in the dialog “Host the editor online”: an account on the host (Fly.io, Google Cloud…). The editor is the app.
      { id: "txmp2tmq", defaultMessage: "Choose the account the editor goes in." },
    );
  }
  return problems;
}

/** What `POST …/editor/plan` is sent: exactly the answers, keys only as ticked. */
export function planRequest(draft: FlowDraft, account: EditorHostAccount | null): HostedEditorRequest {
  return {
    host: draft.host ?? "",
    account: chosenAccount(draft, account),
    name: draft.name.trim(),
    address: normalizeAddress(draft.address),
    ...(draft.previewAddress.trim() ? { previewAddress: normalizeAddress(draft.previewAddress) } : {}),
    ...(draft.liveAddress.trim() ? { liveAddress: normalizeAddress(draft.liveAddress) } : {}),
    ...(Object.keys(draft.options).length > 0 ? { options: { ...draft.options } } : {}),
    handover: { repository: draft.handover.repository, identity: draft.handover.identity, liveAddress: draft.handover.liveAddress, keys: [...draft.handover.keys] },
  };
}

/** A plan is good for fifteen minutes; a little earlier it is asked again, so it can't run out between reading and saying yes. */
export const PLAN_FRESH_MS = 14 * 60_000;

export function planIsStale(plannedAt: number, now: number = Date.now()): boolean {
  return now - plannedAt > PLAN_FRESH_MS;
}

// ─────────────────────────────────────────────────────────────── access keys

/** Every required key is stored. */
export function keysReady(host: Pick<EditorHostInfo, "credentials" | "secrets">): boolean {
  return host.credentials.every((credential) => !credential.required || secretOf(host, credential.secret)?.configured);
}

export function secretOf(host: Pick<EditorHostInfo, "secrets">, name: SecretName): SecretStatus | undefined {
  return host.secrets.find((secret) => secret.name === name);
}

export function blockingGaps(account: EditorHostAccount | null): EditorHostAccount["gaps"] {
  return (account?.gaps ?? []).filter((gap) => gap.blocking);
}

export function byHandGaps(account: EditorHostAccount | null): EditorHostAccount["gaps"] {
  return (account?.gaps ?? []).filter((gap) => !gap.blocking);
}

/**
 * Keys a hosted editor could use, the assistant's first, each as its tick
 * box says it: its name with the last four characters (`{hint}`), and what it
 * lets the editor there do. The host's own keys (Fly.io) are never offered:
 * a hosted editor doesn't create other editors.
 */
export const HANDOVER_KEYS: Array<{ name: SecretName; label: Descriptor; does: Descriptor }> = [
  {
    name: "anthropic",
    /* i18n: A tick box in the dialog “Host the editor online”, step “What it will be handed”: hand this key to the hosted
       editor. {hint} is the key's last four characters (“9f3a”). The assistant is the AI you chat with. */
    label: message({ id: "xer0yx7e", defaultMessage: "The assistant’s key, ending in {hint}" }),
    // i18n: Under the tick box “The assistant’s key, ending in …” in the dialog “Host the editor online”. “A copy”: the key stays on this computer too.
    does: message({ id: "fu2qeos3", defaultMessage: "Lets the assistant answer on the hosted editor. A copy." }),
  },
  {
    name: "openai",
    // i18n: A tick box in the dialog “Host the editor online”, step “What it will be handed”: hand this key to the hosted editor. {hint} is the key's last four characters. OpenAI is a company name.
    label: message({ id: "esfn42pt", defaultMessage: "The OpenAI key, ending in {hint}" }),
    // i18n: Under the tick box “The OpenAI key, ending in …” in the dialog “Host the editor online”. “A copy”: the key stays on this computer too.
    does: message({ id: "finvjp03", defaultMessage: "Lets the hosted editor make images with OpenAI. A copy." }),
  },
  {
    name: "google",
    // i18n: A tick box in the dialog “Host the editor online”, step “What it will be handed”: hand this key to the hosted editor. {hint} is the key's last four characters. Google AI is a company's service.
    label: message({ id: "hhbu2btv", defaultMessage: "The Google AI key, ending in {hint}" }),
    // i18n: Under the tick box “The Google AI key, ending in …” in the dialog “Host the editor online”. “A copy”: the key stays on this computer too.
    does: message({ id: "gh29ac74", defaultMessage: "Lets the hosted editor make images with Google. A copy." }),
  },
  {
    name: "cloudflare",
    // i18n: A tick box in the dialog “Host the editor online”, step “What it will be handed”: hand this key to the hosted editor. {hint} is the key's last four characters. Cloudflare is a company name.
    label: message({ id: "jomcmkc4", defaultMessage: "The Cloudflare key, ending in {hint}" }),
    // i18n: Under the tick box “The Cloudflare key, ending in …” in the dialog “Host the editor online”. “A copy”: the key stays on this computer too.
    does: message({ id: "r0fmwyr4", defaultMessage: "Lets the hosted editor put the site online with Cloudflare. A copy." }),
  },
  {
    name: "vercel",
    // i18n: A tick box in the dialog “Host the editor online”, step “What it will be handed”: hand this key to the hosted editor. {hint} is the key's last four characters. Vercel is a company name.
    label: message({ id: "i8fr07hf", defaultMessage: "The Vercel key, ending in {hint}" }),
    // i18n: Under the tick box “The Vercel key, ending in …” in the dialog “Host the editor online”. “A copy”: the key stays on this computer too.
    does: message({ id: "dh9lkdq4", defaultMessage: "Lets the hosted editor put the site online with Vercel. A copy." }),
  },
];

/** The stored keys that may be handed over, in the order above. */
export function offeredKeys(secrets: SecretStatus[] | undefined): Array<(typeof HANDOVER_KEYS)[number] & { hint: string }> {
  return HANDOVER_KEYS.flatMap((key) => {
    const secret = secrets?.find((entry) => entry.name === key.name);
    return secret?.configured ? [{ ...key, hint: secret.hint ?? "····" }] : [];
  });
}

/** Tick or untick one key. Only names that are offered can end up in the list. */
export function toggleKey(keys: SecretName[], name: SecretName, on: boolean): SecretName[] {
  const rest = keys.filter((key) => key !== name);
  return on ? [...rest, name] : rest;
}

/** A repository address without anything that would let someone in (https://user:secret@host/… → https://host/…). */
export function displayRepository(remote: string | undefined | null): string | null {
  const text = remote?.trim();
  if (!text) return null;
  return text.replace(/^(https?:\/\/)[^@/]+@/i, "$1");
}

// ─────────────────────────────────────────────────────────────── words

/** A price as the host's price page writes it: "$13", "€4.50" (cents dropped when `whole`); "4,50 $" in Russian. */
function price(value: number, currency: CostEstimate["currency"], whole: boolean): string {
  const digits = whole ? 0 : 2;
  return currencyText(whole ? Math.round(value) : value, currency, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** "$13", "$4.50": a month's figure as the host's price page writes it, whole from ten up. */
function monthlyFigure(cost: Pick<CostEstimate, "monthly" | "currency">): string {
  return price(cost.monthly, cost.currency, cost.monthly >= 10);
}

/** "$12.69", "€0.00": one line of a cost. */
export function amount(value: number, currency: CostEstimate["currency"]): string {
  return price(value, currency, false);
}

/** "23 Nov 2026" from "2026-11-23", in `locale` or else the app's format locale; the day as written, whatever the time zone. */
export function priceDate(checked: string, locale?: string): string {
  const date = new Date(`${checked}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return checked;
  const options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" };
  return locale ? date.toLocaleDateString(locale, options) : dateText(date, options);
}

/**
 * The plan's headline cost, true for the choice made. `monthly` is a month
 * awake all day; a computer that sleeps while unused usually costs less, so
 * its headline is a range — from `low` when the estimate gives one, else an
 * upper bound (the lower figure is never read out of the note's prose).
 */
export function costHeadline(cost: Pick<CostEstimate, "monthly" | "currency">, { sleeps = false, low = null }: { sleeps?: boolean; low?: number | null } = {}): string {
  const intl = currentIntl();
  // i18n: A host's cost on its own line (a host's choice in the dialog “Host the editor online”, the plan's cost), when it costs nothing a month.
  if (cost.monthly <= 0) return intl.formatMessage({ id: "r1pd0cl0", defaultMessage: "No monthly cost" });
  const top = monthlyFigure(cost);
  // i18n: A host's estimated cost on its own line (a host's choice in the dialog “Host the editor online”, the plan's cost). {amount} is a price with its currency sign (“$13”, “€4.50”).
  if (!sleeps) return intl.formatMessage({ id: "bqo310eg", defaultMessage: "About {amount} a month" }, { amount: top });
  if (low !== null && low > 0 && low < cost.monthly) {
    return intl.formatMessage(
      /* i18n: The plan's cost in the dialog “Host the editor online”, for a computer that sleeps while nobody uses the
         editor. {low} and {top} are prices with their currency sign (“$2”, “$13”). */
      { id: "p14bdg8g", defaultMessage: "About {low} to {top} a month — it sleeps while nobody is using it" },
      { low: price(Math.max(1, low), cost.currency, true), top },
    );
  }
  return intl.formatMessage(
    /* i18n: The plan's cost in the dialog “Host the editor online”, for a computer that sleeps while nobody uses the editor,
       when only the most it costs is known. {top} is a price with its currency sign (“$13”). */
    { id: "okt9upq3", defaultMessage: "Up to about {top} a month — it sleeps while nobody is using it, so it usually costs much less" },
    { top },
  );
}

/** Whether the choices made let the editor sleep while nobody uses it (a host's `sleep` choice, on unless turned off). */
export function sleepsWhileUnused(host: Pick<EditorHostInfo, "options">, options: Record<string, string> | undefined): boolean {
  const choice = host.options.find((option) => option.key === "sleep");
  if (!choice) return false;
  return (options?.sleep ?? choice.default) !== "off";
}

/** A key's name without the "(optional)" a plugin's host may put in it (the built-in hosts say none): the Optional badge says that once. */
export function credentialName(label: string): string {
  return label.replace(/\s*\(optional\)\s*$/i, "");
}

/**
 * What a checked key can reach, one line each, by name: the accounts on the
 * host it can create the editor in, and the domains it can add the editor's
 * names to (domains are always on Cloudflare). The gaps follow these.
 */
export function reachLines(host: Pick<EditorHostInfo, "name">, account: Pick<EditorHostAccount, "accounts" | "domains">): string[] {
  const intl = currentIntl();
  const lines: string[] = [];
  // i18n: An account's name on a host, in quotation marks, in a list of them (“Studio”, “Personal”).
  const quoted = account.accounts.map((entry) => intl.formatMessage({ id: "b77o4xw5", defaultMessage: "“{account}”" }, { account: entry.name || entry.id }));
  if (quoted.length > 0) {
    /* i18n: In the dialog “Host the editor online”, step Connect, after checking a key: where on the host it can create the
       editor (the app). {host} is the host's name (Fly.io, Google Cloud…); {accounts} its accounts, each in quotation marks,
       joined with “or” (“Studio” or “Personal”). */
    lines.push(intl.formatMessage({ id: "ztqecvwr", defaultMessage: "On {host} it can create the editor in {accounts}." }, { host: host.name, accounts: joinWords(quoted, "or") }));
  }
  const domains = account.domains.map((domain) => domain.name);
  if (domains.length > 0) {
    lines.push(
      intl.formatMessage(
        /* i18n: In the dialog “Host the editor online”, step Connect, after checking a key: the domains it can add the
           editor's three names to. {provider} is Cloudflare (a company name); {domains} the domains, joined with “and”
           (example.com and example.org); {count} is how many there are, never shown. =1 is exactly one domain: say it there.
           Every other branch is two or more, so where “one” also covers 21 (Russian, Ukrainian), don't give “one” the
           single-domain words: other alone is enough. */
        { id: "f5qv0jph", defaultMessage: "{count, plural, =1 {On {provider} it can add the editor’s names to {domains}.} other {On {provider} it can add the editor’s names to {domains}.}}" },
        // i18n-ignore: a company name.
        { provider: "Cloudflare", domains: joinWords(domains), count: domains.length },
      ),
    );
  }
  return lines;
}

// ─────────────────────────────────────────────────────────────── what is created and removed

/* Each is a row's heading in a numbered list of what putting the editor online creates on a host, or what removing it
   deletes, in the dialogs “Host the editor online” and “Remove the hosted editor”; the thing's own name on the host
   follows it in small type. */
const RESOURCE_WORDS: Record<string, Descriptor> = {
  // i18n: A row in the list of what is created on a host: the app the hosted editor runs as (a host's “app”, like on Fly.io).
  app: message({ id: "prcyhcg5", defaultMessage: "The app" }),
  // i18n: A row in the list of what is created on a host: the internet (IP) address the hosted editor answers at.
  ip: message({ id: "y8aww9au", defaultMessage: "An address" }),
  // i18n: A row in the list of what is created on a host: the disk that keeps the hosted editor's files (a host's “volume”).
  volume: message({ id: "ozlcltcf", defaultMessage: "The disk" }),
  // i18n: A row in the list of what is created on a host: the computer (virtual machine) the hosted editor runs on.
  machine: message({ id: "jsn8k4ep", defaultMessage: "The computer" }),
  // i18n: A row in the list of what is created on a host: the HTTPS certificate for the hosted editor's address.
  certificate: message({ id: "xl8y3lgh", defaultMessage: "A certificate" }),
  // i18n: A row in the list of what is created on a host: a DNS record, said plainly, at the company that runs the person's domain.
  "dns-record": message({ id: "ruo0o772", defaultMessage: "A name at your domain’s provider" }),
  // i18n: A row in the list of what is created on a host: the secure tunnel (Cloudflare Tunnel) that reaches the person's own computer.
  tunnel: message({ id: "aimtl4h7", defaultMessage: "The tunnel" }),
  // i18n: A row in the list of what is created on a host: a private network made for the hosted editor alone (Google Cloud).
  network: message({ id: "udi49kwe", defaultMessage: "A network of its own" }),
  // i18n: A row in the list of what is created on a host: the subnet of the editor's own network (Google Cloud).
  subnet: message({ id: "xh47qwji", defaultMessage: "Its subnet" }),
  // i18n: A row in the list of what is created on a host: a firewall rule that lets web traffic in (Google Cloud).
  "firewall-rule": message({ id: "xne9lkxv", defaultMessage: "A firewall rule" }),
  // i18n: A row in the list of what is created on a host: a reserved internet address that stays the same (Google Cloud).
  address: message({ id: "adhcjxug", defaultMessage: "A fixed address" }),
  // i18n: A row in the list of what is created on a host: the disk that keeps the hosted editor's files (Google Cloud).
  disk: message({ id: "l20c8ud5", defaultMessage: "The disk" }),
};

/** The built-in hosts make their DNS names on Cloudflare (Fly.io and Google Cloud through the Cloudflare key, Cloudflare on itself). */
const DNS_ON_CLOUDFLARE = new Set(["fly", "gcp", "cloudflare"]);

/**
 * Where a resource lives: the host, or Cloudflare for a built-in host's DNS names. Null when nothing says (a plugin host's DNS name).
 * So a host's things are in two places at most: on it, and on Cloudflare or nowhere said.
 */
export function resourcePlace(resource: Pick<HostedResource, "kind">, host: { id: string; name: string }): string | null {
  // i18n-ignore: a company name, shown as the place a list of things is on.
  if (resource.kind === "dns-record") return DNS_ON_CLOUDFLARE.has(host.id) ? "Cloudflare" : null;
  return host.name;
}

/** Resources grouped by where they live, in the order they are made; `start` numbers each group on from the last. */
export function resourceGroups(resources: HostedResource[], host: { id: string; name: string }): Array<{ place: string | null; resources: HostedResource[]; start: number }> {
  const groups: Array<{ place: string | null; resources: HostedResource[]; start: number }> = [];
  for (const resource of resources) {
    const place = resourcePlace(resource, host);
    let group = groups.find((entry) => entry.place === place);
    if (!group) {
      group = { place, resources: [], start: 0 };
      groups.push(group);
    }
    group.resources.push(resource);
  }
  let next = 1;
  for (const group of groups) {
    group.start = next;
    next += group.resources.length;
  }
  return groups;
}

/** Names the person knows for the ids a record keeps: the host's accounts (Fly.io's organizations) and its places. */
export interface KnownNames {
  accounts?: Array<{ id: string; name: string }>;
  regions?: Array<{ id: string; name: string }>;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A record's words kept as written, from before details were sentences ("3 GB in lhr", "In the organization acme"),
 * with the names the person knows put for the codes in them, as the screens always did: a place by its name ("in
 * London (UK)"), a zone by its region's name holding the zone's code ("in Iowa (us-central1-a)"; left as written when
 * the name doesn't hold the region's code), and the app's organization by its name.
 */
function withKnownNames(detail: string, kind: string, known: KnownNames): string {
  let words = detail;
  for (const region of known.regions ?? []) {
    if (!region.id || !region.name || region.id === region.name) continue;
    words = words.replace(new RegExp(`\\bin ${escape(region.id)}(-[a-z]+)?(?![\\w-])`, "g"), (whole: string, zone: string | undefined) => {
      if (!zone) return `in ${region.name}`;
      return region.name.includes(region.id) ? `in ${region.name.replace(region.id, region.id + zone)}` : whole;
    });
  }
  if (kind === "app") {
    for (const account of known.accounts ?? []) {
      if (account.id && account.name && account.id !== account.name) words = words.replace(new RegExp(`(^|\\s)${escape(account.id)}(?=$|[\\s,.;])`), `$1“${account.name}”`);
    }
  }
  return words;
}

/**
 * One resource as a row: what it is in plain words, then its name (left out
 * when the server says its detail already names it), then the detail as the
 * server said it — or, for Fly.io's app, the organization it is in by its
 * name, when that is known. A record's words kept as written get the names
 * the person knows for the codes in them.
 */
export function resourceWords(resource: HostedResource, known: KnownNames = {}): { what: string | null; name: string | null; detail: string | null } {
  let detail = resource.detail?.trim() || null;
  if (detail && resource.detailAsWritten) detail = withKnownNames(detail, resource.kind, known);
  const organization = resource.organization ? known.accounts?.find((account) => account.id === resource.organization)?.name : undefined;
  if (detail && organization && organization !== resource.organization) {
    detail = currentIntl().formatMessage(
      // i18n: The detail of Fly.io's app in the lists of what is created and removed. {organization} is the name of the Fly.io organization it is in.
      { id: "ty3za7zv", defaultMessage: "In the organization “{organization}”" },
      { organization },
    );
  }
  const name = resource.name.trim() || null;
  if (detail && name && detail === name) detail = null;
  const what = RESOURCE_WORDS[resource.kind];
  return { what: what ? currentIntl().formatMessage(what) : null, name: name && detail && resource.namedInDetail ? null : name, detail };
}

/**
 * "Deleted 8 things from Fly.io and 3 from Cloudflare." — what a finished
 * removal took, by where it was: two places at most (see `resourcePlace`),
 * one of which may be unnamed.
 */
export function removedLine(removal: Pick<HostedEditorRemoval, "resources">, host: { id: string; name: string }): string {
  const intl = currentIntl();
  const [first, second] = resourceGroups(removal.resources, host);
  // i18n: In the dialog “Remove the hosted editor” once it's removed, when nothing had been created on an account (the editor ran on the person's own computer).
  if (!first) return intl.formatMessage({ id: "gbsbgdhb", defaultMessage: "Nothing was on an account. Stop the editor on your own computer too." });
  const count = first.resources.length;
  if (!second) {
    return first.place
      ? /* i18n: In the dialog “Remove the hosted editor” once it's removed: how many things were deleted, and where. {place} is a host (Fly.io, Cloudflare…). */ intl.formatMessage({ id: "qe0l9a2n", defaultMessage: "Deleted {count, plural, one {# thing} other {# things}} from {place}." }, { count, place: first.place })
      : /* i18n: In the dialog “Remove the hosted editor” once it's removed: how many things were deleted, where the host didn't say. */ intl.formatMessage({ id: "a53qchws", defaultMessage: "Deleted {count, plural, one {# thing} other {# things}}." }, { count });
  }
  const more = second.resources.length;
  if (!first.place) {
    return intl.formatMessage(
      /* i18n: In the dialog “Remove the hosted editor” once it's removed: things deleted in two places, the first not named.
         {count} things somewhere, {more} more things on {morePlace}, a host (Fly.io, Cloudflare…). English leaves out the noun
         after {more}; give it every plural form your language needs. */
      { id: "m58nc9cu", defaultMessage: "Deleted {count, plural, one {# thing} other {# things}} and {more, plural, other {#}} from {morePlace}." },
      { count, more, morePlace: second.place ?? "" },
    );
  }
  if (!second.place) {
    return intl.formatMessage(
      /* i18n: In the dialog “Remove the hosted editor” once it's removed: things deleted in two places, the second not named.
         {count} things on {place}, a host (Fly.io…), and {more} more things elsewhere. English leaves out the noun after {more};
         give it every plural form your language needs. */
      { id: "h32epief", defaultMessage: "Deleted {count, plural, one {# thing} other {# things}} from {place} and {more, plural, other {#}}." },
      { count, place: first.place, more },
    );
  }
  return intl.formatMessage(
    /* i18n: In the dialog “Remove the hosted editor” once it's removed: things deleted in two places. {count} things on
       {place}, a host (Fly.io, Google Cloud…), and {more} more things on {morePlace} (Cloudflare). English leaves out the noun
       after {more}; give it every plural form your language needs. */
    { id: "o71hjknp", defaultMessage: "Deleted {count, plural, one {# thing} other {# things}} from {place} and {more, plural, other {#}} from {morePlace}." },
    { count, place: first.place, more, morePlace: second.place },
  );
}

export function kindWords(kind: EditorHostInfo["kind"]): string {
  return kind === "managed"
    ? /* i18n: Under a host's name in the dialog “Host the editor online”: the host creates the editor on the person's own account there (Fly.io, Google Cloud). */ currentIntl().formatMessage({ id: "htbsf7sp", defaultMessage: "Created for you on your account" })
    : /* i18n: Under a host's name in the dialog “Host the editor online”: the person starts the editor on a computer of their own, with files this app gives them. */ currentIntl().formatMessage({ id: "upcvs7eo", defaultMessage: "You start it on a computer of your own" });
}

export type Tone = "neutral" | "success" | "warning" | "danger" | "busy";

/** How the hosted editor is, as the Online screen's Editor online card says it beside a coloured dot. Short. */
export function healthWords(health: HostedEditorHealth): { text: string; tone: Tone } {
  const intl = currentIntl();
  switch (health) {
    case "healthy":
      return { text: /* i18n: The hosted editor's state on the Online screen's Editor online card: it answers. Short. */ intl.formatMessage({ id: "h1x4n9jb", defaultMessage: "Running" }), tone: "success" };
    case "setup":
      return { text: /* i18n: The hosted editor's state on the Online screen's Editor online card: it runs, but nobody has opened its first run (its one-time setup page) yet. Short. */ intl.formatMessage({ id: "ywsac2qn", defaultMessage: "Waiting for first run" }), tone: "warning" };
    case "starting":
      return { text: /* i18n: The hosted editor's state on the Online screen's Editor online card: it is starting up. Short. */ intl.formatMessage({ id: "bplbkuqb", defaultMessage: "Starting" }), tone: "busy" };
    case "unreachable":
      return { text: /* i18n: The hosted editor's state on the Online screen's Editor online card: it doesn't answer. Short. */ intl.formatMessage({ id: "rpxdmupo", defaultMessage: "Can’t be reached" }), tone: "danger" };
    default:
      return { text: /* i18n: The hosted editor's state on the Online screen's Editor online card, when it couldn't be checked. Short. */ intl.formatMessage({ id: "s2prgn6r", defaultMessage: "Not known" }), tone: "neutral" };
  }
}

// ─────────────────────────────────────────────────────────────── the card

/** The editor's hostname, from what this computer made or from the site's settings. */
export function editorAddress(status: Pick<HostedEditorStatus, "config" | "record"> | null | undefined): string | null {
  if (status?.record) return status.record.addresses.editor;
  const url = status?.config?.url;
  if (!url) return null;
  return url.replace(/^https?:\/\//i, "").replace(/\/+$/, "") || null;
}

/**
 * none: offer to host it. online: the site has an editor (perhaps still
 * waiting for steps to be run: `pending`). unfinished: this computer made
 * part of one — a create that stopped — with nothing left to run and the
 * site's settings not naming it: it can only be removed.
 */
export function cardState(status: Pick<HostedEditorStatus, "config" | "record" | "pending"> | null | undefined): "none" | "online" | "unfinished" {
  if (!status || (!status.config && !status.record)) return "none";
  if (!status.config && status.record && !status.record.handedOver && !status.pending) return "unfinished";
  return "online";
}

/** "Version 0.0.9 → 0.1.0. Its disk and everything on it stay as they are.": the hint under Upgrade. */
export function upgradeLine(status: Pick<HostedEditorStatus, "runningVersion" | "record" | "currentVersion">): string {
  const from = status.runningVersion ?? status.record?.version ?? null;
  return from
    ? /* i18n: Under the Upgrade button on the Online screen's Editor online card. {from} is the hosted editor's version now, {to} the
         one it would get (“0.0.9”, “0.1.0”). Its disk keeps the editor's files. */ currentIntl().formatMessage({ id: "o6y5xelx", defaultMessage: "Version {from} → {to}. Its disk and everything on it stay as they are." }, { from, to: status.currentVersion })
    : /* i18n: Under the Upgrade button on the Online screen's Editor online card, when its version now isn't known. {to} is the
         version it would get (“0.1.0”). Its disk keeps the editor's files. */ currentIntl().formatMessage({ id: "tba53v8x", defaultMessage: "To version {to}. Its disk and everything on it stay as they are." }, { to: status.currentVersion });
}

/** Typed to confirm a removal: the address as shown, forgiving a scheme, a trailing slash or dot, and case. */
export function removalConfirmed(typed: string, address: string): boolean {
  const clean = (value: string) => value.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, "").replace(/\.$/, "");
  return clean(typed) !== "" && clean(typed) === clean(address);
}

/** Which of the three plain stages a running create is in. */
export function creationStages(job: Job | null, managed: boolean): Array<{ label: string; state: "done" | "current" | "todo" }> {
  const intl = currentIntl();
  const labels = managed
    ? [
        // i18n: First of three stages shown while the editor is put online on a host (the dialog “Host the editor online”): making it on the person's account there.
        intl.formatMessage({ id: "s63f37hv", defaultMessage: "Creating it on your account" }),
        // i18n: Second of three stages while the editor is put online on a host: waiting until the new editor answers.
        intl.formatMessage({ id: "lft4xw95", defaultMessage: "Waiting for it to answer" }),
        // i18n: Last of three stages while the editor is put online on a host: giving the new editor the site.
        intl.formatMessage({ id: "lho526gb", defaultMessage: "Handing the site over" }),
      ]
    : [
        // i18n: First of two stages while the files are made for an editor the person starts on their own computer (the dialog “Host the editor online”).
        intl.formatMessage({ id: "r7buk3ky", defaultMessage: "Getting it ready" }),
        // i18n: Second of two stages while the files are made for an editor the person starts on their own computer.
        intl.formatMessage({ id: "l3nc1xmu", defaultMessage: "Writing the files" }),
      ];
  const progress = job?.state === "done" ? 1 : (job?.progress ?? 0);
  const at = job?.state === "done" ? labels.length : managed ? (progress >= 0.9 ? 2 : progress >= 0.6 ? 1 : 0) : progress >= 0.6 ? 1 : 0;
  return labels.map((label, index) => ({ label, state: index < at ? "done" : index === at ? "current" : "todo" }));
}
