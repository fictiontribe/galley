/**
 * API keys. The environment wins (a deployment or a developer's shell decides,
 * and the app can't override it); otherwise keys live in a SecretStore — by
 * default `<home>/secrets.json`, readable by this user only. The desktop shell
 * can swap in the OS keychain by passing its own store.
 */
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { GalleyError } from "../errors";
import type { SecretName, SecretStatus } from "../types";
import { rememberSecret } from "./errors";
import { normalizeServiceAccountKey, serviceAccountKeyHint } from "../hosting/gcp-api";
import { say, type Said } from "../messages/said";

/**
 * Names are the app's own keys (SecretName) or a plugin's secrets
 * ("plugin:<plugin>:<key>", or a built-in plugin's shared name such as
 * "openrouter") — see plugins/settings.ts.
 */
export interface SecretStore {
  get(name: string): Promise<string | null>;
  set(name: string, value: string | null): Promise<void>;
}

export const SECRET_ENV: Record<SecretName, string[]> = {
  anthropic: ["ANTHROPIC_API_KEY"],
  openai: ["OPENAI_API_KEY"],
  google: ["GEMINI_API_KEY", "GOOGLE_API_KEY"],
  // The names each host's own CLI reads, so a shell set up for wrangler or vercel just works.
  cloudflare: ["CLOUDFLARE_API_TOKEN"],
  vercel: ["VERCEL_TOKEN"],
  // What flyctl reads, so a shell set up for it just works.
  fly: ["FLY_API_TOKEN"],
  // The whole key file's text (GOOGLE_APPLICATION_CREDENTIALS names a file; this holds what is in it).
  gcp: ["GOOGLE_APPLICATION_CREDENTIALS_JSON"],
  search_data: ["GALLEY_SEARCH_DATA_KEY", "SEARCH_DATA_API_KEY"],
};

/** Rough shapes — enough to catch a pasted sentence or the wrong service's key — and how to tell the right one. */
const SHAPES: Record<SecretName, { test: RegExp; hint: Said }> = {
  anthropic: {
    test: /^sk-ant-[A-Za-z0-9_-]{16,}$/,
    // i18n: “They” are Anthropic's API keys.
    hint: say({ id: "arxjwmpq", defaultMessage: "They start with “sk-ant-”." }),
  },
  openai: {
    test: /^sk-[A-Za-z0-9_-]{16,}$/,
    // i18n: “They” are OpenAI's API keys.
    hint: say({ id: "kw9khv40", defaultMessage: "They start with “sk-”." }),
  },
  google: {
    // The older keys start "AIza"; the newer ones start "AQ." and have a dot in them.
    test: /^(?:AQ\.[A-Za-z0-9._-]{20,}|[A-Za-z0-9_-]{20,})$/,
    // i18n: “They” are Google AI's API keys.
    hint: say({ id: "gkmvkevk", defaultMessage: "They are a single word, usually starting with “AIza” or “AQ.”." }),
  },
  cloudflare: {
    test: /^[A-Za-z0-9_-]{30,}$/,
    // i18n: “It” is a Cloudflare access key.
    hint: say({ id: "g2w5ezw8", defaultMessage: "Copy it from the page Cloudflare shows right after you create it: one long word of letters and numbers." }),
  },
  vercel: {
    test: /^[A-Za-z0-9_-]{20,}$/,
    // i18n: “It” is a Vercel access key.
    hint: say({ id: "m0u5dk2r", defaultMessage: "Copy it from the page Vercel shows right after you create it: one long word of letters and numbers." }),
  },
  // Fly.io shows its keys as "FlyV1 fm2_…" (one or more parts joined by commas); the whole string, prefix included, is the key.
  fly: { test: /^(?:FlyV1 )?[A-Za-z0-9_]+_[A-Za-z0-9_+/=,.-]{20,}$/, hint: say({ id: "mrbh9nt2", defaultMessage: "Copy the whole key Fly.io shows, including “FlyV1” at the start." }) },
  // Checked by parsing it (normalizeSecret), not by this pattern.
  gcp: {
    test: /^\{[\s\S]*\}$/,
    hint: say({ id: "r77heeko", defaultMessage: "Paste the whole JSON file Google Cloud downloads for a service account's key: it starts with “'{'” and says \"type\": \"service_account\"." }),
  },
  // Accepts login:password or a base64 / bearer token (optional leading "Basic " stripped on normalize).
  search_data: { test: /^[A-Za-z0-9._@:+/=-]{8,512}$/, hint: say({ id: "oyjjtsez", defaultMessage: "Paste your login:password or base64 API credentials." }) },
};

export function envSecret(env: NodeJS.ProcessEnv, name: SecretName): string | null {
  for (const variable of SECRET_ENV[name]) {
    const value = env[variable]?.trim();

    if (value) return value;
  }
  return null;
}

/** A pasted key of the wrong shape, and how to tell the right one. */
function notLike(name: SecretName): Said {
  // i18n: Which key is chosen by {secret}; each choice is a noun phrase with its article. {hint} is a sentence of its own.
  return say({ id: "fq5sp9lj", defaultMessage: "That doesn't look like {secret, select, anthropic {an Anthropic API key} openai {an OpenAI API key} google {a Google AI API key} cloudflare {a Cloudflare access key (API token)} vercel {a Vercel access key (access token)} fly {a Fly.io access key (organization token)} gcp {a key file from Google Cloud (a service account's JSON key)} search_data {a live search data API key} other {the key}}. {hint}" }, { secret: name, hint: SHAPES[name].hint });
}

/** Trims a pasted key and rejects obviously wrong shapes. Never echoes the value. */
export function normalizeSecret(name: SecretName, value: string): string {
  const trimmed = value.trim().replace(/^["']|["']$/g, "");

  // i18n: Which key is chosen by {secret}; each choice is a noun phrase with its article.
  if (trimmed === "") throw new GalleyError("invalid", say({ id: "gnw9cba6", defaultMessage: "Paste {secret, select, anthropic {an Anthropic API key} openai {an OpenAI API key} google {a Google AI API key} cloudflare {a Cloudflare access key (API token)} vercel {a Vercel access key (access token)} fly {a Fly.io access key (organization token)} gcp {a key file from Google Cloud (a service account's JSON key)} search_data {a live search data API key} other {the key}} to save it." }, { secret: name }));
  // A JSON document, not one word: stored compact, whatever line breaks it lost or kept on the way.
  if (name === "gcp") {
    const key = normalizeServiceAccountKey(value);

    if (!key) throw new GalleyError("invalid", notLike(name));
    return key;
  }
  // Fly.io's keys are the one shape with a space in them ("FlyV1 fm2_…"), and they are long.
  const key =
    name === "fly"
      ? trimmed.replace(/^FlyV1\s+/, "FlyV1 ")
      : name === "search_data"
        ? trimmed.replace(/^Basic\s+/i, "")
        : trimmed;
  const body = name === "fly" ? key.replace(/^FlyV1 /, "") : key;

  if (/\s/.test(body) || key.length > (name === "fly" ? 8192 : 512) || !SHAPES[name].test.test(key)) {
    throw new GalleyError("invalid", notLike(name));
  }
  if (name === "openai" && key.startsWith("sk-ant-")) {
    throw new GalleyError("invalid", say({ id: "l7mbkyri", defaultMessage: "That's an Anthropic key. Paste it under the assistant's key instead." }));
  }
  return key;
}

/** The last four characters shown for a stored key — for a Google Cloud key file, of its key id, never of the private key. */
export function secretHint(name: string, value: string): string {
  if (name === "gcp") return serviceAccountKeyHint(value) ?? "····";
  return value.slice(-4);
}

export function statusFor(name: SecretName, value: string | null, source: SecretStatus["source"]): SecretStatus {
  if (!value) return { name, configured: false, source: null };
  return { name, configured: true, source, hint: secretHint(name, value) };
}

type SecretFile = Partial<Record<string, string>>;

/** `<home>/secrets.json`, mode 0600 inside a 0700 directory, written atomically. */
export function createFileSecretStore(home: string): SecretStore {
  const file = join(home, "secrets.json");
  let queue: Promise<unknown> = Promise.resolve();

  async function load(): Promise<SecretFile> {
    try {
      const parsed = JSON.parse(await readFile(file, "utf8")) as unknown;

      return parsed && typeof parsed === "object" ? (parsed as SecretFile) : {};
    } catch {
      return {};
    }
  }

  return {
    async get(name) {
      const value = (await load())[name];

      if (typeof value !== "string" || value === "") return null;
      rememberSecret(value);
      return value;
    },
    set(name, value) {
      const task = async () => {
        await mkdir(home, { recursive: true, mode: 0o700 });
        // An existing home may have been created with the default umask.
        await chmod(home, 0o700);
        const data = await load();

        if (value === null) delete data[name];
        else data[name] = value;
        const temp = join(home, `.secrets-${randomUUID()}.tmp`);

        await writeFile(temp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
        await chmod(temp, 0o600);
        await rename(temp, file);
      };
      const run = queue.then(task, task);

      queue = run.catch(() => undefined);
      return run;
    },
  };
}
