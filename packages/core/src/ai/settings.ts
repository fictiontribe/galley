/**
 * Settings: `<home>/settings.json` (model, effort, image provider, author,
 * appearance, the default theme's id and the app's language), secrets (a site's own key first, then the environment, then the
 * SecretStore — see site-settings.ts) and usage.
 */
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { GalleyError } from "../errors";
import { tidyName } from "../install/names";
import type { AssistantProviderInfo, Effort, SecretName, SecretStatus, Settings, SettingsPatch, SettingsService, UsageSummary } from "../types";
import { rememberSecret } from "./errors";
import { builtinImageHandles } from "../plugins/defaults";
import { keyCode, keyConfigured, providerInfo, type ImageProviderSource } from "./images/providers";
import { DEPLOYMENT_KEY_REFUSED, hidesKeyHint, isDeploymentKey, readManagedAiConfig } from "./credits";
import { DEFAULT_MODEL, MODELS, isKnownModel } from "./models";
import { BUILTIN_ASSISTANT_LABEL, BUILTIN_ASSISTANT_PROVIDER, managedKeyConfigured, type AssistantProviderHandle, type AssistantProviderSource } from "./providers";
import { createFileSecretStore, envSecret, normalizeSecret, SECRET_ENV, statusFor, type SecretStore } from "./secrets";
import { appendUsage, readUsage, summarizeUsage, type UsageLine } from "./usage";
import type { PreviewPolicySettings, SiteUsageTotals } from "../types";
import { currentSiteId, isSiteId } from "../site/scope";
import { createSiteSettingsStore, describeConnections, resolveSecret } from "./site-settings";
import { DEFAULT_PREVIEW_POLICY, PREVIEW_LIMITS } from "../site/preview-policy";
import { isThemeId } from "../themes/contract";
import { isAppLanguage, type AppLanguage } from "../app-language";
import { runGit } from "../workspace/git";
import { say } from "../messages/said";

const SECRET_NAMES: SecretName[] = ["anthropic", "openai", "google", "cloudflare", "vercel", "fly", "gcp", "search_data"];
const EFFORTS: Effort[] = ["low", "medium", "high", "xhigh"];

const StoredSettings = z.object({
  ai: z.object({ attachmentLimitMB: z.number().int().min(1).max(25).optional(), provider: z.string().optional(), model: z.string().optional(), effort: z.enum(EFFORTS).optional() }).optional(),
  images: z.object({ provider: z.string().nullable().optional(), model: z.string().nullable().optional() }).optional(),
  videos: z.object({ provider: z.string().nullable().optional(), model: z.string().nullable().optional() }).optional(),
  author: z.object({ name: z.string().optional(), email: z.string().optional() }).optional(),
  // A default theme that isn't a theme's id (a hand edit) is ignored on its own; it never makes the rest of the file unreadable.
  appearance: z.object({ theme: z.enum(["system", "light", "dark"]).optional(), look: z.string().refine(isThemeId).optional().catch(undefined) }).optional(),
  previews: z.object({ maxRunning: z.number().int().optional(), idleMinutes: z.number().int().optional() }).optional(),
  // Absent: none chosen. One that isn't a language the app has (a hand edit, or one since dropped) reads as none.
  language: z.custom<AppLanguage>(isAppLanguage).optional().catch(undefined),
});
type Stored = z.infer<typeof StoredSettings>;

export interface SettingsServiceOptions {
  home: string;
  env?: NodeJS.ProcessEnv;
  secretStore?: SecretStore;
  /** The image providers Settings may choose from — the plugin registry's. Default: the built-in ones. */
  imageProviders?: ImageProviderSource;
  /** The services the assistant can run on besides the built-in one — the plugin registry's. Default: none. */
  assistantProviders?: AssistantProviderSource;
  /** The video services Settings may choose from — the plugin registry's. Without it, any well-formed id is kept. */
  videoProviders?: () => ReadonlyArray<{ id: string; label: string }>;
  /** Test seam: the clock used to bucket usage. */
  now?: () => number;
}

export interface GalleySettingsService extends SettingsService {
  /** Where the current key for a secret comes from, without reading it. `siteId` as in `get`. */
  secretStatus(name: SecretName, options?: { siteId?: string }): Promise<SecretStatus>;
  /** The preview limits in force (defaults when unset). */
  previewPolicy(): Promise<PreviewPolicySettings>;
}

/** Where git finds its configuration, from the environment this service was given (a test pins its own). */
function gitConfigLocation(env: NodeJS.ProcessEnv): Record<string, string> {
  const out: Record<string, string> = {};

  for (const [name, value] of Object.entries(env)) {
    if (value !== undefined && (name.startsWith("GIT_CONFIG") || name === "HOME" || name === "XDG_CONFIG_HOME")) out[name] = value;
  }
  return out;
}

/**
 * The machine's git identity, read once (read-only, never written). Asked the way every other git call is
 * (runGit, with its base settings), and from this service's own folder: not from wherever the process was
 * started, so a repository that happens to be the working folder doesn't lend its identity.
 */
function gitIdentityReader(home: string, env: NodeJS.ProcessEnv): () => Promise<{ name: string; email: string }> {
  let cached: Promise<{ name: string; email: string }> | null = null;
  const read = async (key: string) => {
    try {
      // The home may not exist yet (a first run reads settings before anything is written there); git can't be
      // started in a folder that isn't there, so the system's temporary folder stands in: no repository either.
      const result = await runGit(existsSync(home) ? home : tmpdir(), ["config", "--get", key], { env: gitConfigLocation(env), readOnly: true, allowFailure: true, timeoutMs: 5_000 });

      return result.code === 0 ? result.text.trim() : "";
    } catch {
      return "";
    }
  };

  return () => {
    cached ??= Promise.all([read("user.name"), read("user.email")]).then(([name, email]) => ({ name, email }));
    return cached;
  };
}

export function createSettingsService(options: SettingsServiceOptions): GalleySettingsService {
  const { home } = options;
  const env = options.env ?? process.env;
  const store = options.secretStore ?? createFileSecretStore(home);
  const now = options.now ?? Date.now;
  const imageProviders = options.imageProviders ?? builtinImageHandles;
  const assistantProviders: AssistantProviderSource = options.assistantProviders ?? (() => []);
  const file = join(home, "settings.json");
  const gitIdentity = gitIdentityReader(home, env);
  let writes: Promise<unknown> = Promise.resolve();

  async function load(): Promise<Stored> {
    try {
      const parsed = StoredSettings.safeParse(JSON.parse(await readFile(file, "utf8")));

      if (!parsed.success) return {};
      const data = parsed.data;

      // A publishing name saved before names were tidied: cleaned as it is read (install/names.ts).
      if (typeof data.author?.name === "string") data.author = { ...data.author, name: tidyName(data.author.name) };
      return data;
    } catch {
      return {};
    }
  }

  /**
   * The saved language, kept from the first read and every write: each API
   * request asks for it (server/src/language.ts), and only this service writes
   * the file. A hand edit is read at the next start.
   */
  let savedLanguage: Promise<AppLanguage | null> | null = null;

  async function save(data: Stored): Promise<void> {
    await mkdir(home, { recursive: true });
    const temp = join(home, `.settings-${randomUUID()}.tmp`);

    await writeFile(temp, `${JSON.stringify(data, null, 2)}\n`);
    await rename(temp, file);
    savedLanguage = Promise.resolve(data.language ?? null);
  }

  const siteSettings = createSiteSettingsStore(home);
  /** The site a call is for: the one named, else the site whose request is being served (site/scope.ts). */
  const siteOf = (options?: { siteId?: string }): string | null => {
    const id = options?.siteId ?? currentSiteId();

    return isSiteId(id) ? id : null;
  };

  // Site's own key → environment → shared stored key (ai/site-settings.ts says why).
  // In managed AI mode, managed AI secrets come strictly from the deployment environment.
  async function secretValue(name: SecretName, siteId: string | null = null): Promise<{ value: string | null; source: SecretStatus["source"] }> {
    if (isDeploymentKey(name, env)) {
      const fromEnv = envSecret(env, name);

      if (fromEnv) rememberSecret(fromEnv);
      return { value: fromEnv, source: fromEnv ? "env" : null };
    }
    const resolved = await resolveSecret(name, siteId, { env, shared: store, sites: siteSettings });

    return { value: resolved.value, source: resolved.source === "env" ? "env" : resolved.value ? "stored" : null };
  }

  async function secretStatus(name: SecretName, options?: { siteId?: string }): Promise<SecretStatus> {
    const { value, source } = await secretValue(name, siteOf(options));
    const status = statusFor(name, value, source);

    // The deployment's key never shows, not even its last four characters.
    if (hidesKeyHint(name, env)) delete status.hint;
    return status;
  }

  async function sharedAuthor(): Promise<{ name: string; email: string }> {
    const [data, identity] = await Promise.all([load(), gitIdentity()]);

    return { name: data.author?.name || identity.name, email: data.author?.email || identity.email };
  }

  async function get(options?: { siteId?: string }): Promise<Settings> {
    const data = await load();
    const siteId = siteOf(options);
    const secrets = await Promise.all(SECRET_NAMES.map((name) => secretStatus(name, siteId ? { siteId } : undefined)));
    const ownAuthor = siteId ? await siteSettings.readAuthor(siteId) : null;
    const configured = new Set(secrets.filter((status) => status.configured).map((status) => status.name));
    const identity = await gitIdentity();
    const assistants = await assistantInfos((secret) => configured.has(secret));
    // The service actually in use: the chosen one while its key is there, else the built-in one — so a key that
    // is taken away never leaves the assistant pointed at a service that would refuse it.
    const assistant = assistants.find((info) => info.id === data.ai?.provider && info.configured) ?? assistants[0]!;
    const model = modelFor(assistant, data.ai?.model);
    const handles = imageProviders();
    const infos = await Promise.all(handles.map(async (handle) => providerInfo(handle, await keyConfigured(handle, (secret) => configured.has(secret)))));
    // The service actually in use: the chosen one while its key is there, else none (the placeholder generator) —
    // so Settings never shows a service as selected that generation would refuse.
    const chosen = infos.find((info) => info.id === data.images?.provider);
    const provider = chosen?.configured ? chosen.id : null;

    return {
      ai: { attachmentLimitMB: data.ai?.attachmentLimitMB ?? 10, provider: assistant.id, model, effort: data.ai?.effort ?? "medium", models: assistant.models, providers: assistants },
      images: {
        provider,
        model: provider ? (data.images?.model ?? null) : null,
        providers: infos,
      },
      videos: { provider: data.videos?.provider ?? null, model: data.videos?.provider ? (data.videos.model ?? null) : null },
      author: ownAuthor ? { name: ownAuthor.name, email: ownAuthor.email } : { name: data.author?.name || identity.name, email: data.author?.email || identity.email },
      authorSaved: Boolean(data.author?.name?.trim() && data.author.email?.trim()),
      appearance: { theme: data.appearance?.theme ?? "system", ...(data.appearance?.look ? { look: data.appearance.look } : {}) },
      language: data.language ?? null,
      secrets,
      previews: previewsFrom(data),
    };
  }

  /** The built-in service first, then every plugin's, each with its models and whether its key is there. */
  async function assistantInfos(builtin: (secret: SecretName) => boolean | Promise<boolean>): Promise<AssistantProviderInfo[]> {
    const own: AssistantProviderInfo = {
      id: BUILTIN_ASSISTANT_PROVIDER,
      label: BUILTIN_ASSISTANT_LABEL,
      configured: await builtin("anthropic"),
      models: MODELS,
      defaultModel: DEFAULT_MODEL,
    };
    const managedConfig = readManagedAiConfig(env);
    // In managed AI mode, only providers explicitly allowlisted in GALLEY_AI_MANAGED_PROVIDERS are offered.
    const allowed = managedConfig.managed ? new Set(managedConfig.providers) : null;
    const offered = allowed ? assistantProviders().filter((handle) => allowed.has(handle.id.toLowerCase())) : assistantProviders();
    const others = await Promise.all(
      offered.map(async (handle): Promise<AssistantProviderInfo> => {
        const models = await handle.models();

        return {
          id: handle.id,
          label: handle.label,
          configured: managedConfig.managed ? await managedKeyConfigured(handle, env) : await keyConfigured(handle, builtin),
          models: models.map((model) => ({ id: model.id, label: model.label, blurb: model.blurb, inputPrice: model.inputPrice, outputPrice: model.outputPrice })),
          defaultModel: handle.defaultModel,
        };
      })
    );

    return [own, ...others];
  }

  /** The model in use on a service: the saved one while that service offers it, else its default. */
  function modelFor(provider: AssistantProviderInfo, saved: string | undefined): string {
    if (provider.id === BUILTIN_ASSISTANT_PROVIDER) return saved && isKnownModel(saved) ? saved : DEFAULT_MODEL;
    return saved && modelAllowed(provider, saved) ? saved : provider.defaultModel;
  }

  /** A plugin's model list may come from its service: when it couldn't be read, a well-formed name is kept rather than lost. */
  function modelAllowed(provider: AssistantProviderInfo, model: string): boolean {
    if (provider.id === BUILTIN_ASSISTANT_PROVIDER) return isKnownModel(model);
    return provider.models.length ? provider.models.some((item) => item.id === model) : /^[\w./:-]{2,120}$/.test(model);
  }

  function assistantKeyHandle(id: string): AssistantProviderHandle | undefined {
    return assistantProviders().find((candidate) => candidate.id === id);
  }

  function previewsFrom(data: Stored): PreviewPolicySettings {
    const clamp = (value: number | undefined, [min, max]: readonly [number, number], fallback: number) =>
      typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;

    return {
      maxRunning: clamp(data.previews?.maxRunning, PREVIEW_LIMITS.maxRunning, DEFAULT_PREVIEW_POLICY.maxRunning),
      idleMinutes: clamp(data.previews?.idleMinutes, PREVIEW_LIMITS.idleMinutes, DEFAULT_PREVIEW_POLICY.idleMinutes),
    };
  }

  async function validatePatch(patch: SettingsPatch): Promise<void> {
    if (patch.ai?.provider !== undefined || patch.ai?.model !== undefined) {
      const builtin = async (secret: SecretName) => (await secretStatus(secret)).configured;
      const assistants = await assistantInfos(builtin);
      const saved = (await load()).ai;
      const wanted = patch.ai.provider ?? assistants.find((info) => info.id === saved?.provider && info.configured)?.id ?? BUILTIN_ASSISTANT_PROVIDER;
      const assistant = assistants.find((info) => info.id === wanted);

      if (!assistant) {
        throw new GalleyError("invalid", say({ id: "uoydtcnw", defaultMessage: "That assistant service isn't available." }), wanted);
      }
      // Choosing a service before its key is there would show it as selected while every message is refused.
      // The built-in one is never refused here: it is what the assistant falls back to, and its own message says how to add the key.
      if (patch.ai.provider !== undefined && assistant.id !== BUILTIN_ASSISTANT_PROVIDER && !assistant.configured) {
        if (readManagedAiConfig(env).managed) {
          // i18n: Said when someone chooses a service for the assistant that the AI included with their Galley AI credits offers, but that isn't set up yet. {label} is the service's name, as its plugin gives it.
          throw new GalleyError("invalid", say({ id: "rt1gdj4h", defaultMessage: "{label} isn't set up on this server yet." }, { label: assistant.label }), assistant.id);
        }
        const key = assistantKeyHandle(assistant.id)?.key ?? null;

        /* i18n: Said when a service for the assistant is chosen in Settings before its key is added. {key} picks the key: openai and
           google are the app's own; unnamed is a plugin's key without a name; other is a plugin's, and {field} is then the key's name as the plugin's settings
           write it, quoted. {label} is the service's name, such as Gemini. */
        throw new GalleyError("invalid", say({ id: "b1tl13v5", defaultMessage: "{key, select, openai {Add an OpenAI API key first, then choose {label}.} google {Add a Google AI API key first, then choose {label}.} unnamed {Add an API key first, then choose {label}.} other {Add the key “{field}” first, then choose {label}.}}" }, { key: key ? keyCode(key) : "unnamed", field: key?.label ?? "", label: assistant.label }), assistant.id);
      }
      if (patch.ai.model !== undefined && !modelAllowed(assistant, patch.ai.model)) {
        throw new GalleyError("invalid", say({ id: "r5mhfdpu", defaultMessage: "That model isn't one of the choices in Settings." }), patch.ai.model);
      }
    }
    const limit = patch.ai?.attachmentLimitMB;
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 25)) {
      // i18n: Assistant settings, file size in megabytes.
      throw new GalleyError("invalid", say({ id: "um9sn7el", defaultMessage: "Choose a whole number from 1 to 25 MB." }));
    }
    if (patch.ai?.effort !== undefined && !EFFORTS.includes(patch.ai.effort)) {
      throw new GalleyError("invalid", say({ id: "t0pcpwls", defaultMessage: "Choose low, medium, high or extra high effort." }), String(patch.ai.effort));
    }
    const provider = patch.images?.provider;
    const handle = provider ? imageProviders().find((candidate) => candidate.id === provider) : undefined;

    if (provider !== undefined && provider !== null && !handle) {
      throw new GalleyError("invalid", say({ id: "ruv3suay", defaultMessage: "That image provider isn't available." }), provider);
    }
    // Choosing a service before its key is there would show it as selected while generation is refused.
    if (handle?.key && !(await keyConfigured(handle, async (secret) => (await secretStatus(secret)).configured))) {
      /* i18n: Said when an image service is chosen in Settings before its key is added. {key} picks the key: openai and
         google are the app's own; unnamed is a plugin's key without a name; other is a plugin's, and {field} is then the key's name as the plugin's settings
         write it, quoted. {label} is the image service's name, such as OpenAI. */
      throw new GalleyError("invalid", say({ id: "uvzui3ni", defaultMessage: "{key, select, openai {Add an OpenAI API key first, then choose {label}.} google {Add a Google AI API key first, then choose {label}.} unnamed {Add an API key first, then choose {label}.} other {Add the key “{field}” first, then choose {label}.}}" }, { key: keyCode(handle.key), field: handle.key.label ?? "", label: handle.label }), provider!);
    }
    if (patch.images?.model !== undefined && patch.images.model !== null) {
      const models = handle ? await handle.models() : null;

      // Model ids are "vendor/name" on routing services, so a slash is allowed.
      if (models && !models.some((model) => model.id === patch.images?.model) && !/^[\w./:-]{2,120}$/.test(patch.images.model)) {
        throw new GalleyError("invalid", say({ id: "n2123jjy", defaultMessage: "That image model name doesn't look right." }), patch.images.model);
      }
    }
    const video = patch.videos?.provider;

    if (video !== undefined && video !== null) {
      const known = options.videoProviders?.();

      if (known ? !known.some((candidate) => candidate.id === video) : !/^[a-z0-9][a-z0-9-]{0,63}$/.test(video)) {
        throw new GalleyError("invalid", say({ id: "ycup0cls", defaultMessage: "That video service isn't available. Turn on its plugin first." }), video);
      }
    }
    // Model ids are "vendor/name" on routing services; the service itself says whether it has one when a video is made.
    if (patch.videos?.model !== undefined && patch.videos.model !== null && !/^[\w./:-]{2,120}$/.test(patch.videos.model)) {
      throw new GalleyError("invalid", say({ id: "hjbshwcm", defaultMessage: "That video model name doesn't look right." }), patch.videos.model);
    }
    const email = patch.author?.email?.trim();

    if (email && !/^[^\s@]+@[^\s@]+$/.test(email)) {
      throw new GalleyError("invalid", say({ id: "f9g7hb6x", defaultMessage: "That email address doesn't look right. It should look like name@example.com." }));
    }
    if (patch.appearance?.theme !== undefined && !["system", "light", "dark"].includes(patch.appearance.theme)) {
      throw new GalleyError("invalid", say({ id: "nm52urae", defaultMessage: "Choose system, light or dark." }));
    }
    // Whether the theme exists is the caller's to check (the server knows the saved and plugin themes); here, only its shape.
    if (patch.appearance?.look !== undefined && !isThemeId(patch.appearance.look)) {
      throw new GalleyError("invalid", say({ id: "svclzjh6", defaultMessage: "Choose one of the themes listed." }));
    }
    for (const key of ["maxRunning", "idleMinutes"] as const) {
      const value = patch.previews?.[key];
      const [min, max] = PREVIEW_LIMITS[key];

      if (value !== undefined && !(Number.isInteger(value) && value >= min && value <= max)) {
        // i18n: Settings for previews: how many may run at once. {min} and {max} are numbers.
        const previews = say({ id: "vsxal7vx", defaultMessage: "Choose between {min} and {max} previews." }, { min, max });
        // i18n: Settings for previews: after how many idle minutes one stops. {min} and {max} are numbers.
        const minutes = say({ id: "vijjgl5x", defaultMessage: "Choose between {min} and {max} minutes." }, { min, max });

        throw new GalleyError("invalid", key === "maxRunning" ? previews : minutes);
      }
    }
  }

  async function authorLayers(options?: { siteId?: string }) {
    const data = await load();
    const siteId = siteOf(options);
    const app = data.author?.name?.trim() && data.author.email?.trim() ? { name: data.author.name.trim(), email: data.author.email.trim() } : null;

    return { site: siteId ? await siteSettings.readAuthor(siteId) : null, app };
  }

  return {
    get,
    authorLayers,

    async look() {
      return (await load()).appearance?.look;
    },

    language() {
      savedLanguage ??= load().then((data) => data.language ?? null);
      return savedLanguage;
    },

    update(patch) {
      const task = async () => {
        await validatePatch(patch);
        const data = await load();
        const language = patch.language === undefined ? data.language : (patch.language ?? undefined);
        const next: Stored = {
          ai: { ...data.ai, ...definedOnly(patch.ai) },
          images: { ...data.images, ...definedOnly(patch.images) },
          ...(patch.videos || data.videos ? { videos: { ...data.videos, ...definedOnly(patch.videos) } } : {}),
          author: {
            ...data.author,
            ...definedOnly({ name: patch.author?.name === undefined ? undefined : tidyName(patch.author.name), email: patch.author?.email?.trim() }),
          },
          appearance: { ...data.appearance, ...definedOnly(patch.appearance) },
          ...(patch.previews || data.previews ? { previews: { ...data.previews, ...definedOnly(patch.previews) } } : {}),
          ...(language ? { language } : {}),
        };

        // Switching provider forgets a model chosen for the previous one.
        if (patch.ai?.provider !== undefined && patch.ai.model === undefined && patch.ai.provider !== (data.ai?.provider ?? BUILTIN_ASSISTANT_PROVIDER)) {
          const { model: _model, ...rest } = next.ai ?? {};

          next.ai = rest;
        }
        if (patch.images?.provider !== undefined && patch.images.model === undefined && patch.images.provider !== data.images?.provider) {
          next.images = { ...next.images, model: null };
        }
        if (patch.videos?.provider !== undefined && patch.videos.model === undefined && patch.videos.provider !== data.videos?.provider) {
          next.videos = { ...next.videos, model: null };
        }
        await save(next);
        return get();
      };
      const result = writes.then(task, task);

      writes = result.catch(() => undefined);
      return result;
    },

    async setSecret(name, value) {
      if (!SECRET_NAMES.includes(name)) throw new GalleyError("invalid", say({ id: "jjl5b70q", defaultMessage: "That isn't a key this app uses." }));
      if (isDeploymentKey(name, env)) {
        throw new GalleyError("invalid", say(DEPLOYMENT_KEY_REFUSED));
      }
      if (envSecret(env, name)) {
        throw new GalleyError(
          "invalid",
          /* i18n: Said when someone pastes a key in Settings that the app's environment already sets. {variable} and
             {alternative} are names of environment variables (settings given when the app starts), such as
             OPENAI_API_KEY: keep them as written. {names} is one when one variable sets this key, two when either
             of two does. */
          say({ id: "ktmxyjlw", defaultMessage: "{names, select, one {This key is set by the environment the app was started from ({variable}), so it can't be changed here. Change it there and restart the app.} other {This key is set by the environment the app was started from ({variable} or {alternative}), so it can't be changed here. Change it there and restart the app.}}" }, envVariables(name))
        );
      }
      if (value === null) {
        await store.set(name, null);
        return statusFor(name, null, null);
      }
      const normalized = normalizeSecret(name, value);

      rememberSecret(normalized);
      await store.set(name, normalized);
      return statusFor(name, normalized, "stored");
    },

    async readSecret(name, options) {
      return (await secretValue(name, siteOf(options))).value;
    },

    secretStatus,

    async previewPolicy() {
      return previewsFrom(await load());
    },

    async usage(options): Promise<UsageSummary> {
      const lines = await readUsage(home);
      const siteId = options?.siteId;

      return summarizeUsage(siteId ? lines.filter((line) => line.siteId === siteId) : lines, now());
    },

    async usageBySite(): Promise<SiteUsageTotals[]> {
      const bySite = new Map<string, UsageLine[]>();

      for (const line of await readUsage(home)) {
        if (typeof line.siteId !== "string") continue;
        const list = bySite.get(line.siteId) ?? [];

        list.push(line);
        bySite.set(line.siteId, list);
      }
      return [...bySite.entries()].map(([siteId, lines]) => {
        const summary = summarizeUsage(lines, now());

        return { siteId, last30: summary.last30, allTime: summary.allTime };
      });
    },

    siteConnections(siteId) {
      return describeConnections(siteId, SECRET_NAMES, { env, shared: store, sites: siteSettings, sharedAuthor });
    },

    async setSiteSecret(siteId, name, value) {
      if (!SECRET_NAMES.includes(name)) throw new GalleyError("invalid", say({ id: "jjl5b70q", defaultMessage: "That isn't a key this app uses." }));
      if (isDeploymentKey(name, env)) {
        throw new GalleyError("invalid", say(DEPLOYMENT_KEY_REFUSED));
      }
      if (!isSiteId(siteId)) throw new GalleyError("not-found", say({ id: "a2vnymyq", defaultMessage: "That site isn't in the list." }), siteId);
      // Unlike the shared key, a site's own key may be set while the environment
      // has one: the site's own wins (site-settings.ts says why).
      if (value === null) await siteSettings.secretsFor(siteId).set(name, null);
      else {
        const normalized = normalizeSecret(name, value);

        rememberSecret(normalized);
        await siteSettings.secretsFor(siteId).set(name, normalized);
      }
      return describeConnections(siteId, SECRET_NAMES, { env, shared: store, sites: siteSettings, sharedAuthor });
    },

    async setSiteAuthor(siteId, author) {
      if (!isSiteId(siteId)) throw new GalleyError("not-found", say({ id: "a2vnymyq", defaultMessage: "That site isn't in the list." }), siteId);
      if (author) {
        const name = tidyName(author.name);
        const email = author.email.trim();

        if (!name || name.length > 200) throw new GalleyError("invalid", say({ id: "x7clg9m9", defaultMessage: "Give the author a name of up to 200 characters." }));
        if (!/^[^\s@]+@[^\s@]+$/.test(email) || email.length > 320) {
          throw new GalleyError("invalid", say({ id: "f9g7hb6x", defaultMessage: "That email address doesn't look right. It should look like name@example.com." }));
        }
        await siteSettings.writeAuthor(siteId, { name, email, ...(author.forAccounts ? { forAccounts: true } : {}) });
      } else {
        await siteSettings.writeAuthor(siteId, null);
      }
      return describeConnections(siteId, SECRET_NAMES, { env, shared: store, sites: siteSettings, sharedAuthor });
    },

    forgetSite(siteId) {
      return siteSettings.forget(siteId);
    },

    async recordUsage(entry) {
      const line: UsageLine = {
        siteId: entry.siteId,
        at: entry.at,
        model: entry.model,
        requests: entry.requests,
        inputTokens: entry.inputTokens,
        outputTokens: entry.outputTokens,
        cacheReadTokens: entry.cacheReadTokens,
        cacheWriteTokens: entry.cacheWriteTokens,
        cost: entry.cost,
        ...(entry.images ? { images: entry.images } : {}),
        ...(entry.videos ? { videos: entry.videos } : {}),
        ...((entry as Partial<UsageLine>).kind === "summary" ? { kind: "summary" as const } : {}),
      };

      try {
        await appendUsage(home, line);
      } catch {
        // Accounting must never break a turn or an image.
      }
    },
  };
}

/** The environment variables that set `name`, for ktmxyjlw: one, or the first two (no key has more). */
function envVariables(name: SecretName): { names: "one" | "two"; variable: string; alternative: string } {
  const [variable = "", alternative] = SECRET_ENV[name];

  return alternative ? { names: "two", variable, alternative } : { names: "one", variable, alternative: "" };
}

function definedOnly<T extends object>(value: T | undefined): Partial<T> {
  if (!value) return {};
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;
}
