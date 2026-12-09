/**
 * Bringing a WordPress site over, as HTTP: upload an export file, take a
 * quick look at a source, plan, run (a cancellable job with plain steps and
 * real counts), the report, and rebuilding page-builder pages with the
 * assistant. The importer (@galley/import-wordpress) does the reading,
 * planning and writing through SiteService, so everything lands as pending
 * changes and nothing is published here.
 *
 * Reading a WordPress address is a request from this server to a host a
 * person typed. In hosted mode every request — the site and every image it
 * names — goes through the forms feature's public-address guard (see the
 * importer's source/guarded.ts); in local mode a WordPress on this computer
 * or the local network is allowed, and the plan says so.
 *
 * An application password arrives in the request that needs it, lives in
 * that request's (or job's) memory, and is dropped when it ends: it is never
 * written, never logged, never in an event, and an error that quoted it is
 * scrubbed before it can be shown.
 */
import { randomUUID, createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, stat, writeFile, appendFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { GalleyError, isSaid, mapStrings, sameMessage, say, type Said } from "@galley/core";
import { speak } from "@galley/core/messages";
import { costFor, DEFAULT_MODEL } from "@galley/core/ai";
import { isPublicAddress, systemResolver } from "@galley/core/forms";
import { isSiteId } from "@galley/core/site";
import type {
  EventBus,
  ImportInspection,
  ImportNoteCode,
  ImportPlanView,
  ImportProblem,
  ImportQuestion,
  ImportRebuildPlan,
  ImportRebuildStatus,
  ImportReportView,
  ImportRunStatus,
  ImportSource,
  ImportStep,
  ImportUpload,
  Job,
  JsonValue,
  SiteService,
} from "@galley/core/types";
import {
  createGuardedFetch,
  defaultsFromAnswers,
  EXPORT_FILE_ROUTE,
  ImportError,
  inspectWordPress,
  planContext,
  planImport,
  readWordPress,
  rebuildRequest,
  runImport,
  type ImportPlan,
  type ImportReport,
  type PlanOptions,
  type RebuildBrief,
  type WordPressSite,
  type WordPressSource,
} from "@galley/import-wordpress";
import { invalid, notFound } from "./errors";
import type { RouteContext, RouteTable } from "./routes";
import type { Services } from "./types";
import * as v from "./validate";

type ImportRouteKey =
  | "POST /api/sites/:siteId/import/upload"
  | "POST /api/sites/:siteId/import/inspect"
  | "POST /api/sites/:siteId/import/plan"
  | "POST /api/sites/:siteId/import/run"
  | "GET /api/sites/:siteId/import/runs/:runId"
  | "POST /api/sites/:siteId/import/runs/:runId/cancel"
  | "GET /api/sites/:siteId/import/report"
  | "POST /api/sites/:siteId/import/rebuild"
  | "GET /api/sites/:siteId/import/rebuild-all"
  | "POST /api/sites/:siteId/import/rebuild-all"
  | "GET /api/sites/:siteId/import/rebuild-all/:jobId"
  | "POST /api/sites/:siteId/import/rebuild-all/:jobId/cancel";

/** Export files: 8 MB a chunk (base64 inflates that under the API's 40 MB body limit), 200 MB in all. */
export const UPLOAD_CHUNK_BYTES = 8 * 1024 * 1024;
export const UPLOAD_MAX_BYTES = 200 * 1024 * 1024;
/** A read site is kept this long, so the plan and the run that follows it don't read it twice. */
const READ_TTL_MS = 30 * 60_000;
/** Uploads nobody used are cleared after a day. */
const UPLOAD_TTL_MS = 24 * 60 * 60_000;
const JOB_EMIT_MS = 200;

// ─────────────────────────────────────────────────────────── validation

const sourceSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("address"),
      address: z.string().trim().min(3, "type the site's address").max(2048),
      user: z.string().trim().min(1).max(200).optional(),
      password: z.string().min(1).max(200).optional(),
    })
    .strict(),
  z.object({ kind: z.literal("file"), uploadId: z.string().regex(/^[a-f0-9-]{36}$/, "it must be an upload id") }).strict(),
]);
const answers = z.record(z.string().min(1).max(200), z.string().max(500)).optional();
export const inspectBody = z.object({ source: sourceSchema }).strict();
export const planBody = z.object({ source: sourceSchema, answers }).strict();
export const uploadChunkBody = z
  .object({
    uploadId: z.string().regex(/^[a-f0-9-]{36}$/).optional(),
    name: z.string().trim().min(1).max(200),
    total: z.number().int().min(1).max(UPLOAD_MAX_BYTES, `export files up to ${UPLOAD_MAX_BYTES / 1024 / 1024} MB can be uploaded`),
    offset: z.number().int().min(0),
    chunk: z.string().min(1).max(Math.ceil((UPLOAD_CHUNK_BYTES * 4) / 3) + 8),
  })
  .strict();
export const rebuildBody = z.object({ path: v.repoPath }).strict();
export const rebuildAllBody = z.object({ paths: z.array(v.repoPath).max(500).optional() }).strict().optional().transform((value) => value ?? {});

// ─────────────────────────────────────────────────────────── the service

interface Upload extends ImportUpload {
  siteId: string;
  file: string;
  received: number;
  total: number;
  done: boolean;
}

interface Read {
  wp: WordPressSite;
  at: number;
  /** Whether the address is on this computer or a private network (local mode only gets this far). */
  privateHost: boolean;
}

interface Run {
  status: ImportRunStatus;
  siteId: string;
  controller: AbortController;
}

interface Stored {
  view: ImportReportView;
  /** The full rebuild briefs: kept on the server, the screen only needs their summary. */
  briefs: RebuildBrief[];
}

interface RebuildRun {
  status: ImportRebuildStatus;
  siteId: string;
  stop: boolean;
  current: { threadId: string } | null;
}

export interface ImportService {
  home: string;
  uploads: Map<string, Upload>;
  reads: Map<string, Read>;
  runs: Map<string, Run>;
  rebuilds: Map<string, RebuildRun>;
  job(id: string): Job | null;
}

export function createImportService(options: { home: string }): ImportService {
  const service: ImportService = {
    home: options.home,
    uploads: new Map(),
    reads: new Map(),
    runs: new Map(),
    rebuilds: new Map(),
    job(id) {
      for (const run of service.runs.values()) if (run.status.job.id === id) return { ...run.status.job };
      return service.rebuilds.get(id)?.status.job ?? null;
    },
  };

  return service;
}

const fallback = new WeakMap<Services, ImportService>();

/** Servers composed without one (tests with fakes) get one on first use, in the default home. */
export function importsOf(services: Services): ImportService {
  if (services.imports) return services.imports;
  let made = fallback.get(services);

  if (!made) {
    made = createImportService({ home: process.env.GALLEY_HOME?.trim() || join(tmpdir(), "galley-import-state") });
    fallback.set(services, made);
  }
  return made;
}

/** `<home>/state/<siteId>/import`: the site's own corner of the app's state folder. Never inside the site. */
function stateDir(service: ImportService, siteId: string): string {
  if (!isSiteId(siteId)) throw notFound(say({ id: "a2vnymyq", defaultMessage: "That site isn't in the list." }));
  return join(service.home, "state", siteId, "import");
}

async function siteOf(c: Parameters<RouteTable["GET /api/sites/:siteId"]>[0], ctx: RouteContext): Promise<SiteService> {
  const site = await ctx.services.registry.get(c.req.param("siteId") ?? "");

  if (!site) throw notFound(say({ id: "cc8ldvtk", defaultMessage: "That site isn't open here. Open it again from the Sites screen." }));
  return site;
}

// ─────────────────────────────────────────────────────────── secrets

/** An error that might quote the password, with the password cut out. */
function scrub(error: unknown, secret: string | undefined): unknown {
  if (!secret) return error;
  const clean = (text: string) => text.split(secret).join("[hidden]");
  const cleanDetail = (text: string | undefined) => (text === undefined ? undefined : clean(text));

  if (error instanceof ImportError) return new ImportError(error.reason, mapStrings(error.said, clean), cleanDetail(error.detail));
  if (error instanceof GalleyError) return new GalleyError(error.code, mapStrings(error.said, clean), cleanDetail(error.detail));
  return new Error(clean(error instanceof Error ? error.message : String(error)));
}

// ─────────────────────────────────────────────────────────── sources

async function isPrivateHost(address: string): Promise<boolean> {
  try {
    const host = new URL(/^https?:\/\//i.test(address) ? address : `https://${address}`).hostname.replace(/^\[|\]$/g, "");
    const resolved = /^[\d.]+$|:/.test(host) ? [{ address: host }] : await systemResolver(host);

    return resolved.some((entry) => !isPublicAddress(entry.address));
  } catch {
    return false;
  }
}

function sourceFor(service: ImportService, siteId: string, source: ImportSource): WordPressSource {
  if (source.kind === "file") {
    const upload = service.uploads.get(source.uploadId);

    if (!upload || upload.siteId !== siteId || !upload.done) throw invalid(say({ id: "scjnfinc", defaultMessage: "That export file isn't here any more. Upload it again." }));
    return { file: upload.file };
  }
  if (source.password && !source.user) throw invalid(say({ id: "dudszktr", defaultMessage: "Add the WordPress user name the application password belongs to." }));
  return { url: source.address, ...(source.user && source.password ? { auth: { user: source.user, password: source.password.replace(/\s+/g, " ").trim() } } : {}) };
}

function readKey(siteId: string, source: ImportSource): string {
  return source.kind === "file" ? `${siteId}|file|${source.uploadId}` : `${siteId}|${source.address.trim().toLowerCase()}|${source.user ?? ""}|${source.password ? createHash("sha256").update(source.password).digest("hex").slice(0, 12) : ""}`;
}

function fetchFor(mode: "local" | "hosted"): typeof fetch {
  return createGuardedFetch({ allowPrivate: mode === "local" });
}

/* i18n: A note in Bring your WordPress site, when the WordPress address is on this computer or the local network. A hosted app
   is one running on a server on the internet. */
const LOCAL_NOTE = say({ id: "ie1li84d", defaultMessage: "This address is on this computer or your local network. That's fine here because the app runs on this computer; a hosted app would refuse it." });

/** An import problem the person can act on, before its sentence is said (where it is kept, or answered). */
type Problem = Omit<ImportProblem, "message"> & { said: Said };

const spoken = ({ said, ...problem }: Problem): ImportProblem => ({ ...problem, message: speak(said) });

/**
 * A site that keeps its content to itself: the reader's sentence ends in its
 * own advice to export a file (import-wordpress source/rest.ts), which is
 * left out here for the two ways forward offered instead; the quick look's
 * sentence (inspect.ts) has no advice of its own, so it is said whole.
 */
function blockedSentence(said: Said): Said {
  const values = said.kind === "message" ? said.values : {};
  const advice = values.exportFileRoute;

  // Compared as messages, not as objects: a scrubbed error's sentences are copies.
  if (!isSaid(advice) || !sameMessage(advice, EXPORT_FILE_ROUTE)) {
    // i18n: {reason} is a sentence of its own: what the WordPress site doesn't allow.
    return say({ id: "xf09r2da", defaultMessage: "{reason} Add an application password, or upload an export file instead." }, { reason: said });
  }
  // i18n: {siteUrl} is the WordPress site's web address. An application password is one WordPress makes under Users › Profile.
  return say({ id: "a5cf8vsl", defaultMessage: "{siteUrl} is a WordPress site, but it doesn't let its content be read over the web. Add an application password, or upload an export file instead." }, { siteUrl: typeof values.siteUrl === "string" ? values.siteUrl : "" });
}

function problemOf(error: unknown, source: ImportSource): Problem | null {
  if (!(error instanceof ImportError)) return null;
  const detail = error.detail ? { detail: error.detail } : {};

  switch (error.reason) {
    case "blocked":
      return { reason: "blocked", said: blockedSentence(error.said), offer: source.kind === "address" ? ["password", "file"] : ["file"], ...detail };
    case "auth":
      return {
        reason: "auth",
        // i18n: “Users › Profile › Application passwords” is where WordPress makes the password: use WordPress's own words for it.
        said: say({ id: "ch4zfrhn", defaultMessage: "WordPress didn't accept that user name and application password. Check both — the password is the one made under Users › Profile › Application passwords." }),
        offer: ["password", "file"],
        ...detail,
      };
    case "not-wordpress":
      return { reason: "not-wordpress", said: say({ id: "y25fplhl", defaultMessage: "That address doesn't answer the way a WordPress site does. Check it, or upload an export file if it is WordPress behind a login." }), offer: ["address", "file"], ...detail };
    case "refused":
      return {
        reason: "refused",
        // i18n: {reason} is a sentence of its own: why the address can't be used.
        said: say({ id: "tq1ac88o", defaultMessage: "{reason} Use the site's public address, or upload an export file." }, { reason: error.said }),
        offer: ["address", "file"],
        ...detail,
      };
    case "file":
      return { reason: "file", said: error.said, offer: ["file"], ...detail };
    default:
      return { reason: "unreachable", said: say({ id: "j29koblp", defaultMessage: "The site didn't answer. Check the address and that the site is up, then try again." }), offer: ["address", "file"], ...detail };
  }
}

async function readSite(service: ImportService, mode: "local" | "hosted", siteId: string, source: ImportSource, signal?: AbortSignal, onProgress?: (label: string) => void): Promise<Read> {
  const key = readKey(siteId, source);
  const cached = service.reads.get(key);

  for (const [other, read] of service.reads) if (Date.now() - read.at > READ_TTL_MS) service.reads.delete(other);
  if (cached && Date.now() - cached.at < READ_TTL_MS) return cached;
  const wpSource = sourceFor(service, siteId, source);
  // Every read here starts fresh in a folder of its own, removed straight after: a signed-in read sees
  // drafts, and the plan must show what the site says now. The read itself is kept in memory for the run.
  const privateCache = "url" in wpSource ? join(tmpdir(), `galley-wp-read-${randomUUID()}`) : null;

  try {
    const wp = await readWordPress(wpSource, {
      ...("url" in wpSource ? { fetch: fetchFor(mode) } : {}),
      ...(privateCache ? { cacheDir: privateCache, fresh: true } : {}),
      ...(signal ? { signal } : {}),
      ...(onProgress ? { onProgress: (event) => onProgress(event.label) } : {}),
    });
    const read: Read = { wp, at: Date.now(), privateHost: source.kind === "address" && mode === "local" && (await isPrivateHost(source.address)) };

    service.reads.set(key, read);
    return read;
  } finally {
    if (privateCache) await rm(privateCache, { recursive: true, force: true });
  }
}

// ─────────────────────────────────────────────────────────── planning

function optionsFrom(site: SiteService, model: Awaited<ReturnType<SiteService["model"]>>, given: Record<string, string>): PlanOptions {
  const options: PlanOptions = {};
  const defaults: Array<{ collection?: string; field: string; value: JsonValue }> = [];

  for (const [id, value] of Object.entries(given)) {
    if (id === "posts-collection") options.postsCollection = value;
    else if (id === "pages-collection") options.pagesCollection = value;
    else if (id.startsWith("default:")) {
      const target = id.slice("default:".length);
      const dot = target.indexOf(".");

      if (dot > 0) defaults.push({ collection: target.slice(0, dot), field: target.slice(dot + 1), value });
    }
  }
  void site;
  const planDefaults = defaultsFromAnswers(model, defaults);

  if (Object.keys(planDefaults).length) options.defaults = planDefaults;
  return options;
}

/**
 * The plan, with every question answered: by the person where they did,
 * otherwise with its default — so the picture shows what pressing Start
 * would actually do. Answering one question can raise another (choosing the
 * blog reveals who its posts are credited to), so it settles in a few rounds.
 */
async function settledPlan(site: SiteService, wp: WordPressSite, given: Record<string, string>): Promise<{ plan: ImportPlan; questions: ImportQuestion[] }> {
  const model = await site.model();
  const context = await planContext(site, model);
  const chosen = { ...given };
  const asked = new Map<string, ImportQuestion>();
  let plan = planImport(wp, model, { ...optionsFrom(site, model, chosen), context });

  for (let round = 0; round < 4 && plan.questions.length; round += 1) {
    let changed = false;

    for (const question of plan.questions) {
      const answer = chosen[question.id] ?? question.default ?? question.options[0]?.value;

      asked.set(question.id, { id: question.id, question: question.question, options: question.options, ...(question.default ? { default: question.default } : {}), answer: answer ?? "" });
      if (answer !== undefined && chosen[question.id] !== answer) {
        chosen[question.id] = answer;
        changed = true;
      }
    }
    if (!changed) break;
    plan = planImport(wp, model, { ...optionsFrom(site, model, chosen), context });
  }
  for (const [id, question] of asked) asked.set(id, { ...question, answer: chosen[id] ?? question.answer });
  return { plan, questions: [...asked.values()] };
}

const BUILDER_NAMES: Record<string, string> = { elementor: "Elementor", divi: "Divi", wpbakery: "WPBakery", beaver: "Beaver Builder" };

function planView(read: Read, plan: ImportPlan, questions: ImportQuestion[], kind: "address" | "file"): ImportPlanView {
  const { wp } = read;
  const images = new Set(plan.items.flatMap((item) => item.media.filter((ref) => ref.role !== "link").map((ref) => ref.url)));
  const destinations: ImportPlanView["destinations"] = [];

  for (const [which, target] of [["posts", plan.posts], ["pages", plan.pages]] as const) {
    if (!target) continue;
    destinations.push({
      kind: which,
      collection: target.collection,
      label: target.label,
      count: plan.items.filter((item) => item.kind === (which === "posts" ? "post" : "page")).length,
      fields: target.fields.map((field) => ({ label: field.label, from: field.from })),
      unmapped: target.unmapped,
    });
  }
  const builders = new Map<string, string[]>();

  for (const item of plan.items) if (item.builder) builders.set(item.builder, [...(builders.get(item.builder) ?? []), item.title]);
  return {
    source: { title: wp.title, siteUrl: wp.siteUrl, kind },
    siteName: plan.siteName,
    counts: {
      posts: plan.items.filter((item) => item.kind === "post").length,
      pages: plan.items.filter((item) => item.kind === "page").length,
      images: images.size,
      authors: wp.authors.length,
      categories: wp.terms.filter((term) => term.taxonomy === "category" && term.slug !== "uncategorized").length,
      tags: wp.terms.filter((term) => term.taxonomy === "post_tag").length,
    },
    destinations,
    builders: [...builders.entries()].map(([builder, titles]) => ({ name: BUILDER_NAMES[builder] ?? builder, count: titles.length, titles })),
    skipped: plan.skipped.map((item) => ({ title: item.title, kind: item.kind, reason: item.reason })),
    // A feature the site really uses (37 comments) says it more specifically than the general line: one row, its words.
    notComing: plan.notImported.map((entry) => {
      const feature = entry.feature && plan.features.find((candidate) => candidate.feature === entry.feature);

      return { what: entry.what, why: feature ? feature.advice : entry.why };
    }),
    features: plan.features.filter((feature) => !plan.notImported.some((entry) => entry.feature === feature.feature)).map((feature) => ({ title: feature.title, advice: feature.advice, where: feature.where })),
    questions,
    redirects: plan.redirects.length,
    seo: {
      descriptions: plan.items.filter((item) => item.seo.description === "seo").length,
      titles: plan.items.filter((item) => item.seo.title === "kept").length,
      canonicals: plan.items.filter((item) => item.seo.canonical).length,
    },
    notes: [...wp.notes, ...(read.privateHost ? [LOCAL_NOTE] : [])].map(speak),
  };
}

// ─────────────────────────────────────────────────────────── jobs

function jobEmitter(events: EventBus, job: Job): { update(patch: Partial<Job>): void; finish(state: "done" | "error", patch?: Partial<Job>): void; get(): Job } {
  let last = 0;
  let timer: NodeJS.Timeout | null = null;
  const emit = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    last = Date.now();
    events.emit({ type: "job", job: { ...job } });
  };

  emit();
  return {
    update(patch) {
      if (job.state !== "running") return;
      Object.assign(job, patch);
      const wait = last + JOB_EMIT_MS - Date.now();

      if (wait <= 0) emit();
      else if (!timer) {
        timer = setTimeout(emit, wait);
        timer.unref?.();
      }
    },
    finish(state, patch = {}) {
      if (job.state !== "running") return;
      Object.assign(job, patch, { state, finishedAt: Date.now() });
      emit();
    },
    get: () => ({ ...job }),
  };
}

/** A step of the import, in words: its name on the run screen and in the job's line. */
function stepName(step: ImportStep["id"]): Said {
  // i18n: The steps of a WordPress import, on its run screen and in its job line. {step} picks which.
  return say({ id: "y4vord7u", defaultMessage: "{step, select, read {Reading the old site} media {Downloading images} posts {Bringing over posts} pages {Bringing over pages} other {Writing the report}}" }, { step });
}

function stepText(step: ImportStep): Said {
  if (!step.total) return stepName(step.id);
  // i18n: The job line of a running WordPress import. {step} is the step's name (such as “Bringing over posts”); {done} of {total} is how far it got.
  return say({ id: "vd0crm0c", defaultMessage: "{step} — {done} of {total}" }, { step: stepName(step.id), done: step.done ?? 0, total: step.total });
}

// ─────────────────────────────────────────────────────────── the report

export function reportView(runId: string, plan: ImportPlan, report: ImportReport, kind: "address" | "file"): ImportReportView {
  const pathOf = new Map<string, string>();

  for (const item of report.items) if (item.path && !pathOf.has(item.title)) pathOf.set(item.title, item.path);
  const at = (title: string, note: string, code: ImportNoteCode) => ({ title, ...(pathOf.get(title) ? { path: pathOf.get(title)! } : {}), note, code });
  const needsLook: ImportReportView["needsLook"] = [];
  const attention = report.needsAttention;

  for (const feature of attention.features) needsLook.push({ id: `feature:${feature.feature}`, title: feature.title, advice: feature.advice, items: feature.where.map((where) => at(where.replace(/ \(\/.*\)$/, ""), where, "feature")) });
  if (attention.shortcodes.length) {
    needsLook.push({
      id: "shortcodes",
      // i18n: A heading on the WordPress import's report over pages that still have WordPress shortcodes (such as [contact-form]) in their text.
      title: speak(say({ id: "h2q3xcmx", defaultMessage: "Shortcodes left in the text" })),
      // i18n: Advice under the heading Shortcodes left in the text, on the WordPress import's report.
      advice: speak(say({ id: "oa3x50z8", defaultMessage: "They show as text until replaced — a contact form shortcode usually becomes this site's contact section." })),
      items: attention.shortcodes.flatMap((shortcode) => shortcode.items.map((title) => at(title, `[${shortcode.name}]`, "shortcode"))),
    });
  }
  if (attention.media.length) {
    // i18n: On the WordPress import's report, in place of a page's name for a file that only the media library used.
    const library = speak(say({ id: "ou2wegcz", defaultMessage: "(the media library)" }));

    needsLook.push({
      id: "media",
      // i18n: A heading on the WordPress import's report over images and files that weren't downloaded.
      title: speak(say({ id: "r3k2ckz6", defaultMessage: "Files that didn't come across" })),
      // i18n: Advice under the heading Files that didn't come across, on the WordPress import's report.
      advice: speak(say({ id: "ggj9gq7r", defaultMessage: "Their place is marked in the text; replace them by hand." })),
      items: attention.media.flatMap((entry) => (entry.items.length ? entry.items : [library]).map((title) => at(title, `${entry.url} — ${entry.reason}`, "media"))),
    });
  }
  if (attention.links.length) {
    needsLook.push({
      id: "links",
      // i18n: A heading on the WordPress import's report over pages with links to old pages that weren't imported.
      title: speak(say({ id: "br3shaiq", defaultMessage: "Links to pages that weren't brought over" })),
      // i18n: Advice under the heading Links to pages that weren't brought over, on the WordPress import's report.
      advice: speak(say({ id: "no38n604", defaultMessage: "They still point at the old site." })),
      items: attention.links.flatMap((entry) => entry.items.map((title) => at(title, entry.url, "link"))),
    });
  }
  // Notes on single items, grouped by what they say: "Description was written from the opening paragraph" once, with every post it applies to.
  // One code can say several things (the opening paragraph, or the text before the "more" break), each its own group, as the words were.
  const grouped = new Map<string, { code: ImportNoteCode; title: string; items: ImportReportView["needsLook"][number]["items"] }>();

  for (const note of attention.notes) {
    const title = (note.heading ?? note.note).replace(/[.。]$/, "");
    const key = `${note.code}\u0000${title.replace(/“[^”]*”/g, "“…”").replace(/\d+/g, "#")}`;
    const group = grouped.get(key) ?? { code: note.code, title, items: [] };

    group.items.push(at(note.title, note.note, note.code));
    grouped.set(key, group);
  }
  const groups = [...grouped.values()].sort((a, b) => b.items.length - a.items.length);
  for (const [index, { code, title, items }] of groups.entries()) {
    const earlier = groups.slice(0, index).filter((group) => group.code === code).length;
    needsLook.push({ id: earlier === 0 ? `note:${code}` : `note:${code}-${earlier + 1}`, title, items });
  }
  const oldUrl = new Map(plan.items.map((item) => [item.path, item.oldUrl]));
  const counted = (action: string) => report.items.filter((item) => item.action === action);

  return {
    runId,
    finishedAt: Date.now(),
    stopped: Boolean(report.stopped),
    source: { title: report.source.title, siteUrl: report.source.siteUrl, kind },
    arrived: {
      posts: report.counts.posts.created,
      pages: report.counts.pages.created,
      images: report.counts.media.saved,
      updated: report.counts.posts.updated + report.counts.pages.updated,
      unchanged: report.counts.posts.unchanged + report.counts.pages.unchanged,
      embeds: report.counts.embeds,
    },
    entries: [...counted("created"), ...counted("updated"), ...counted("unchanged")]
      .filter((item) => item.path)
      .map((item) => ({ title: item.title, kind: item.kind === "page" ? "page" : "post", path: item.path!, newUrl: item.newUrl, oldUrl: item.oldUrl, action: item.action as "created" | "updated" | "unchanged" })),
    needsLook,
    notImported: report.items.filter((item) => item.action === "skipped" || item.action === "held-back").map((item) => ({ title: item.title, ...(item.path ? { path: item.path } : {}), note: item.reason ?? speak(NOT_BROUGHT_OVER) })),
    leftBehind: report.notImported,
    rebuilds: report.rebuilds.map((rebuild) => ({
      title: rebuild.title,
      path: rebuild.path,
      url: rebuild.url,
      originalUrl: safeHttpUrl(oldUrl.get(rebuild.path)),
      builder: BUILDER_NAMES[rebuild.builder] ?? rebuild.builder,
      sections: rebuild.outline.sections.length,
      matched: rebuild.suggestions.filter((suggestion) => suggestion.blockType).length,
    })),
    redirects: { count: report.redirects.length, file: report.files.find((file) => file.endsWith("_redirects")) ?? null, list: report.redirects },
    seo: report.seo,
    files: report.files,
  };
}

// i18n: On the WordPress import's report, why an item wasn't imported, when no reason was recorded.
const NOT_BROUGHT_OVER = say({ id: "i319ftn5", defaultMessage: "It wasn't brought over." });

function safeHttpUrl(raw: string | undefined): string {
  if (!raw) return "";
  try {
    const parsed = new URL(raw);

    return parsed.protocol === "http:" || parsed.protocol === "https:" ? raw : "";
  } catch {
    return "";
  }
}

async function saveReport(service: ImportService, siteId: string, stored: Stored): Promise<void> {
  const dir = stateDir(service, siteId);

  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(join(dir, "report.json"), JSON.stringify(stored), { mode: 0o600 });
}

/**
 * Where each entry an import wrote stands: still pending; in a version
 * published after the import ended; otherwise discarded (a discarded new
 * entry is gone, a discarded update is back as it was — either way it is
 * neither pending nor published).
 */
export function importStanding(written: readonly string[], pending: ReadonlySet<string>, publishedSince: ReadonlySet<string>): NonNullable<ImportReportView["standing"]> {
  const standing = { pending: 0, published: 0, discarded: 0 };

  for (const path of written) {
    if (pending.has(path)) standing.pending += 1;
    else if (publishedSince.has(path)) standing.published += 1;
    else standing.discarded += 1;
  }
  return standing;
}

/** How far back the version history is read for publishes since an import. */
const HISTORY_LIMIT = 500;

async function standingNow(site: SiteService, view: ImportReportView): Promise<NonNullable<ImportReportView["standing"]>> {
  const written = view.entries.filter((entry) => entry.action !== "unchanged").map((entry) => entry.path);
  const pending = new Set(site.pendingPaths?.() ?? (await site.changes()).files.map((file) => file.path));
  const published = new Set<string>();

  // Only what pending doesn't explain needs the history.
  if (written.some((path) => !pending.has(path))) {
    for (const version of await site.history(HISTORY_LIMIT).catch(() => [])) {
      // Commit times are whole seconds; the import's end isn't.
      if (Date.parse(version.date) < view.finishedAt - 1000) continue;
      for (const file of version.files) published.add(file);
    }
  }
  return importStanding(written, pending, published);
}

async function loadReport(service: ImportService, siteId: string): Promise<Stored | null> {
  try {
    return JSON.parse(await readFile(join(stateDir(service, siteId), "report.json"), "utf8")) as Stored;
  } catch {
    return null;
  }
}

// ─────────────────────────────────────────────────────────── running

function startRun(ctx: RouteContext, site: SiteService, source: ImportSource, given: Record<string, string>): ImportRunStatus {
  const service = importsOf(ctx.services);
  const mode = ctx.options.mode;

  for (const run of service.runs.values()) {
    if (run.siteId === site.id && run.status.state === "running") throw new GalleyError("busy", say({ id: "amk11iie", defaultMessage: "An import into this site is already running. Wait for it, or stop it first." }));
  }
  const id = randomUUID();
  // i18n: The job line of a WordPress import that has just started.
  const label = say({ id: "gwptf0ah", defaultMessage: "Bringing your WordPress site over" });
  const job: Job = { id, kind: "import", label: speak(label), state: "running", startedAt: Date.now(), siteId: site.id, progress: 0 };
  const emitter = jobEmitter(ctx.services.events, job);
  const steps: ImportStep[] = (["read", "media", "posts", "pages", "finish"] as const).map((step) => ({ id: step, label: speak(stepName(step)), state: "waiting" }));
  // i18n: Where a WordPress import stands, before its first step.
  const starting = say({ id: "f3dthbcj", defaultMessage: "Starting…" });
  const status: ImportRunStatus = { id, job: emitter.get(), state: "running", steps, message: speak(starting) };
  const run: Run = { status, siteId: site.id, controller: new AbortController() };
  // The password is only in this closure, for as long as the job runs.
  let secret: string | undefined = source.kind === "address" ? source.password : undefined;
  let held: ImportSource | null = source;

  service.runs.set(id, run);
  const step = (which: ImportStep["id"], patch: Partial<ImportStep>) => {
    const current = steps.find((entry) => entry.id === which)!;

    Object.assign(current, patch);
    // Steps before the running one are done; a run can skip one that had nothing to do.
    if (patch.state === "running") for (const entry of steps) if (entry !== current && entry.state === "running") entry.state = "done";
    const weights = { read: 0.1, media: 0.45, posts: 0.3, pages: 0.1, finish: 0.05 };
    let progress = 0;

    for (const entry of steps) {
      if (entry.state === "done" || entry.state === "skipped") progress += weights[entry.id];
      else if (entry.state === "running") progress += weights[entry.id] * (entry.total ? (entry.done ?? 0) / entry.total : 0.3);
    }
    // i18n: Where a running WordPress import stands. {step} is its job line (such as “Bringing over posts — 41 of 312”).
    const where = say({ id: "hnp43g6v", defaultMessage: "{step}…" }, { step: stepText(current) });

    status.message = speak(where);
    emitter.update({ label: speak(stepText(current)), progress: Math.min(0.99, progress) });
    status.job = emitter.get();
  };

  void (async () => {
    try {
      step("read", { state: "running" });
      const read = await readSite(service, mode, site.id, held!, run.controller.signal, () => undefined);
      const { plan } = await settledPlan(site, read.wp, given);

      step("read", { state: "done" });
      // Nothing is read again from here on: the password has done its job.
      secret = undefined;
      held = null;
      const report = await runImport(site, read.wp, plan, {
        signal: run.controller.signal,
        writeRedirects: true,
        redirectFiles: "import-folder",
        fetch: fetchFor(mode),
        onProgress: (event) => {
          if (event.phase === "media") step("media", { state: "running", done: event.done, total: event.total });
          else if (event.phase === "entries") step(event.kind === "pages" ? "pages" : "posts", { state: "running", done: event.done, total: event.total });
        },
      });

      // Steps a stopped run never reached stay "waiting" (not reached); a finished run's empty steps had nothing to do.
      for (const entry of steps) if (entry.state === "waiting" && entry.id !== "finish" && !report.stopped) entry.state = "skipped";
      for (const entry of steps) if (entry.state === "running") entry.state = report.stopped ? "stopped" : "done";
      step("finish", { state: "running" });
      const view = reportView(id, plan, report, source.kind);

      await saveReport(service, site.id, { view, briefs: report.rebuilds });
      step("finish", { state: "done" });
      status.report = view;
      status.state = report.stopped ? "stopped" : "done";
      const kept = view.arrived.posts + view.arrived.pages + view.arrived.updated;

      /* i18n: How a stopped WordPress import ended. {kept} is how many entries had arrived, {images} how many images. Pending
         changes are the ones waiting in Proof. */
      const stopped = say({ id: "an5huykm", defaultMessage: "Stopped. {kept, plural, one {# entry} other {# entries}} and {images, plural, one {# image} other {# images}} had arrived; they're kept as pending changes. Start again to bring the rest — nothing is duplicated." }, { kept, images: view.arrived.images });
      // i18n: The job line of a WordPress import that was stopped.
      const stoppedLabel = say({ id: "tn46epeh", defaultMessage: "Import stopped — what arrived is kept" });
      // i18n: The job line of a WordPress import that finished.
      const finishedLabel = say({ id: "s0mfw3qi", defaultMessage: "WordPress import finished" });

      status.message = report.stopped ? speak(stopped) : doneMessage(view);
      emitter.finish("done", { label: speak(report.stopped ? stoppedLabel : finishedLabel), detail: status.message, progress: 1 });
    } catch (error) {
      const clean = scrub(error, secret);
      const aborted = clean instanceof ImportError && clean.reason === "aborted";

      for (const entry of steps) if (entry.state === "running" || entry.state === "waiting") entry.state = aborted ? "stopped" : entry.state === "running" ? "stopped" : "waiting";
      status.state = aborted ? "stopped" : "error";
      status.message = speak(
        aborted
          ? say({ id: "jnuvvn7f", defaultMessage: "Stopped before anything was written." })
          : clean instanceof GalleyError
            ? clean.said
            : say({ id: "f1steai6", defaultMessage: "The import couldn't finish because of an unexpected problem. What arrived is kept as pending changes." })
      );
      const problem = held ? problemOf(clean, held) : problemOf(clean, { kind: "file", uploadId: "" });

      if (problem) status.problem = spoken(problem);
      emitter.finish(aborted ? "done" : "error", { detail: status.message });
    } finally {
      secret = undefined;
      held = null;
      status.job = emitter.get();
      // A finished read isn't needed any more: the next look at the source sees what is there now.
      for (const [key] of service.reads) if (key.startsWith(`${site.id}|`)) service.reads.delete(key);
    }
  })();
  status.job = emitter.get();
  return status;
}

// ─────────────────────────────────────────────────────────── rebuilding with the assistant

function sectionTypesOf(model: Awaited<ReturnType<SiteService["model"]>>, path: string): Array<{ type: string; label?: string }> {
  const collection = model.collections.find((entry) => path.startsWith(`${entry.path.replace(/\/+$/, "")}/`)) ?? model.collections.find((entry) => entry.id === "pages");
  const blocks = collection?.fields.find((field) => field.type === "blocks")?.blocks ?? [];

  return blocks.map((block) => ({ type: block.type, ...(block.label ? { label: block.label } : {}) }));
}

async function startRebuild(ctx: RouteContext, site: SiteService, stored: Stored, path: string): Promise<{ threadId: string; turnId: string }> {
  const brief = stored.briefs.find((entry) => entry.path === path);
  const summary = stored.view.rebuilds.find((entry) => entry.path === path);

  if (!brief || !summary) throw notFound(say({ id: "x3lj1h3a", defaultMessage: "That page wasn't flagged as a page-builder page in the last import." }));
  if (!(await site.readEntry(path).catch(() => null))) throw notFound(say({ id: "oij75dcg", defaultMessage: "That page isn't in the site any more." }));
  const model = await site.model();
  const text = rebuildRequest(brief, sectionTypesOf(model, path), summary.originalUrl || undefined);
  const thread = await ctx.services.agent.createThread(site.id, { title: `Rebuild “${brief.title}”`, mode: "build" });
  const { turnId } = await ctx.services.agent.send(site.id, thread.id, { text, mode: "build", context: { entryPath: path, ...(summary.url ? { urlPath: summary.url } : {}) } });

  summary.threadId = thread.id;
  await saveReport(importsOf(ctx.services), site.id, stored);
  return { threadId: thread.id, turnId };
}

/**
 * A rough price for rebuilding the pages: a build-mode turn reads the page
 * and the section types, writes the sections, and checks — several model
 * requests, most of each prompt read from the cache. The range is wide on
 * purpose; it's said to be an estimate.
 */
function estimateFor(model: string, briefs: Array<{ chars: number }>): { low: number; high: number } | null {
  let low = 0;
  let high = 0;

  for (const brief of briefs) {
    const fresh = Math.ceil(brief.chars / 3.5);
    const lo = costFor(model, { inputTokens: 6 * (2_000 + fresh / 3), outputTokens: 6 * 1_200, cacheReadTokens: 6 * 14_000, cacheWriteTokens: 18_000 });
    const hi = costFor(model, { inputTokens: 14 * (4_000 + fresh / 2), outputTokens: 14 * 2_500, cacheReadTokens: 14 * 26_000, cacheWriteTokens: 40_000 });

    if (lo === null || hi === null) return null;
    low += lo;
    high += hi;
  }
  return { low: Math.round(low * 100) / 100, high: Math.round(high * 100) / 100 };
}

async function rebuildPlan(ctx: RouteContext, site: SiteService): Promise<ImportRebuildPlan> {
  const stored = await loadReport(importsOf(ctx.services), site.id);
  const settings = await ctx.services.settings.get();
  const model = settings.ai.model || DEFAULT_MODEL;
  const pages = (stored?.view.rebuilds ?? []).map((entry) => ({ path: entry.path, title: entry.title, rebuilt: Boolean(entry.threadId) }));
  const siteModel = await site.model();
  const chars = (stored?.briefs ?? []).filter((brief) => pages.some((page) => page.path === brief.path)).map((brief) => ({ chars: rebuildRequest(brief, sectionTypesOf(siteModel, brief.path)).length }));

  return {
    pages,
    model,
    estimate: estimateFor(model, chars),
    connected: settings.secrets.some((secret) => secret.name === "anthropic" && secret.configured),
    /* i18n: In the Rebuild all dialog of the WordPress import: how rebuilding pages with the assistant works. Proof is where
       changes wait to be checked; “App settings › Usage” is a place in the app: use its names there. */
    note: speak(say({ id: "jkgv3kkv", defaultMessage: "Each page is rebuilt in its own conversation, one after another, and lands in Proof for you to check. The cost is an estimate at list prices; what was really spent shows in App settings › Usage." })),
  };
}

function startRebuildAll(ctx: RouteContext, site: SiteService, stored: Stored, paths: string[] | undefined): ImportRebuildStatus {
  const service = importsOf(ctx.services);

  for (const queue of service.rebuilds.values()) if (queue.siteId === site.id && queue.status.job.state === "running") throw new GalleyError("busy", say({ id: "yxibc4wh", defaultMessage: "The pages are already being rebuilt. Wait for that, or stop it first." }));
  const chosen = stored.view.rebuilds.filter((entry) => !paths || paths.includes(entry.path));

  if (!chosen.length) throw invalid(say({ id: "nmcp759o", defaultMessage: "There are no page-builder pages to rebuild." }));
  // i18n: The job line when pages of a WordPress import start being rebuilt with the assistant. {count} is how many pages. Sections are the blocks a page of this site is built from.
  const label = say({ id: "mokzxbwu", defaultMessage: "{count, plural, one {Rebuilding # page with sections} other {Rebuilding # pages with sections}}" }, { count: chosen.length });
  const job: Job = { id: randomUUID(), kind: "import", label: speak(label), state: "running", startedAt: Date.now(), siteId: site.id, progress: 0 };
  const emitter = jobEmitter(ctx.services.events, job);
  const status: ImportRebuildStatus = { job: emitter.get(), pages: chosen.map((entry) => ({ path: entry.path, title: entry.title, state: "waiting" })) };
  const queue: RebuildRun = { status, siteId: site.id, stop: false, current: null };

  service.rebuilds.set(job.id, queue);
  void (async () => {
    for (const [index, page] of status.pages.entries()) {
      if (queue.stop) {
        page.state = "stopped";
        continue;
      }
      page.state = "working";
      // i18n: The job line while one page is rebuilt with the assistant. {title} is the page's title; {number} of {total} is how far the queue got.
      const working = say({ id: "h7cnbkqm", defaultMessage: "Rebuilding “{title}” — {number} of {total}" }, { title: page.title, number: index + 1, total: status.pages.length });

      emitter.update({ label: speak(working), progress: index / status.pages.length });
      status.job = emitter.get();
      try {
        // One turn at a time: wait for this page's turn to end before the next starts.
        let threadId = "";
        let expected = "";
        const ended = new Promise<string | null>((resolve) => {
          const off = ctx.services.events.subscribe((event) => {
            if ((event.type === "chat.done" || event.type === "chat.error") && event.siteId === site.id && event.threadId === threadId && (!expected || event.turnId === expected)) {
              off();
              resolve(event.type === "chat.error" ? event.message : null);
            }
          });
        });
        const started = await startRebuild(ctx, site, stored, page.path);

        threadId = started.threadId;
        expected = started.turnId;
        page.threadId = threadId;
        queue.current = { threadId };
        const failure = await ended;

        page.state = queue.stop ? "stopped" : failure ? "failed" : "done";
        if (failure) page.reason = failure;
      } catch (error) {
        page.state = "failed";
        // i18n: “It” is the rebuild of one imported page by the assistant.
        const unstarted = say({ id: "ymmnxkqp", defaultMessage: "It couldn't be started." });

        page.reason = speak(error instanceof GalleyError ? error.said : unstarted);
        if (error instanceof GalleyError && (error.code === "unconfigured" || error.code === "busy")) queue.stop = true;
      } finally {
        queue.current = null;
      }
    }
    const done = status.pages.filter((page) => page.state === "done").length;

    // i18n: The job line when rebuilding pages with the assistant was stopped. {done} of {total} is how many were rebuilt.
    const stopped = say({ id: "tuxs3xgl", defaultMessage: "Rebuilding stopped — {done} of {total} done" }, { done, total: status.pages.length });
    // i18n: The job line when rebuilding pages with the assistant finished. {done} of {total} is how many were rebuilt.
    const finished = say({ id: "wrghzo9i", defaultMessage: "{total, plural, one {Rebuilt {done} of # pages} other {Rebuilt {done} of # pages}}" }, { done, total: status.pages.length });
    // i18n: Under the job line when rebuilding pages with the assistant ended. Proof is where changes wait to be checked.
    const waiting = say({ id: "lcxlijfb", defaultMessage: "Each page is waiting in Proof." });

    emitter.finish("done", { label: speak(queue.stop ? stopped : finished), progress: 1, detail: speak(waiting) });
    status.job = emitter.get();
  })();
  return status;
}

// ─────────────────────────────────────────────────────────── uploads

/** Whether the first bytes are a WordPress export (an RSS file in WordPress's export namespace). */
/**
 * The line a finished import ends on. When entries were left out it says so
 * and points at the report: "0 posts … are waiting in Proof" alone reads as
 * if the old site had no posts.
 */
export function doneMessage(view: Pick<ImportReportView, "arrived" | "notImported">): string {
  const { posts, pages, images } = view.arrived;
  const left = view.notImported.length;

  if (!left) {
    // i18n: How a WordPress import ended. {posts}, {pages} and {images} are how many arrived. Proof is where changes wait to be checked.
    return speak(say({ id: "w4i1b2nq", defaultMessage: "Done. {posts, plural, one {# post} other {# posts}}, {pages, plural, one {# page} other {# pages}} and {images, plural, one {# image} other {# images}} are waiting in Proof." }, { posts, pages, images }));
  }
  /* i18n: How a WordPress import ended when some entries were left out. {posts}, {pages} and {images} are how many arrived;
     {left} is how many were left out. Proof is where changes wait to be checked. */
  return speak(say({ id: "gcak00rl", defaultMessage: "Done. {posts, plural, one {# post} other {# posts}}, {pages, plural, one {# page} other {# pages}} and {images, plural, one {# image} other {# images}} are waiting in Proof. {left, plural, one {# entry was} other {# entries were}} left out; the report says why." }, { posts, pages, images, left }));
}

export function looksLikeWordPressExport(head: Buffer): boolean {
  const text = head.subarray(0, 64 * 1024).toString("utf8").replace(/^﻿/, "");

  return /^\s*(<\?xml[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*)*<rss\b/i.test(text) && /xmlns:wp="https?:\/\/wordpress\.org\/export\//i.test(text);
}

async function pruneUploads(service: ImportService, siteId: string): Promise<void> {
  const dir = join(stateDir(service, siteId), "uploads");
  const names = await readdir(dir).catch(() => [] as string[]);

  for (const name of names) {
    const file = join(dir, name);
    const info = await stat(file).catch(() => null);

    if (info && Date.now() - info.mtimeMs > UPLOAD_TTL_MS) await rm(file, { force: true });
  }
}

async function receiveChunk(service: ImportService, siteId: string, body: z.output<typeof uploadChunkBody>): Promise<{ uploadId: string; received: number; upload: ImportUpload | null }> {
  const bytes = Buffer.from(body.chunk, "base64");

  if (bytes.length === 0 || bytes.length > UPLOAD_CHUNK_BYTES) throw invalid(say({ id: "wrsy16vd", defaultMessage: "That part of the file arrived empty or too large. Try the upload again." }));
  let upload = body.uploadId ? service.uploads.get(body.uploadId) : undefined;

  if (body.uploadId && (!upload || upload.siteId !== siteId)) throw invalid(say({ id: "pudfho0z", defaultMessage: "That upload isn't here any more. Start it again." }));
  if (!upload) {
    if (body.offset !== 0) throw invalid(say({ id: "rk47qt33", defaultMessage: "An upload has to start at the beginning of the file." }));
    if (!looksLikeWordPressExport(bytes)) {
      throw invalid(say({ id: "q0aoep6g", defaultMessage: "That file isn't a WordPress export. In WordPress, open Tools › Export, choose “All content”, and upload the file it downloads (it ends in .xml)." }));
    }
    await pruneUploads(service, siteId);
    const id = randomUUID();
    const dir = join(stateDir(service, siteId), "uploads");

    await mkdir(dir, { recursive: true, mode: 0o700 });
    upload = { id, siteId, name: body.name.replace(/[\\/]/g, "_"), size: body.total, total: body.total, file: join(dir, `${id}.xml`), received: 0, done: false };
    service.uploads.set(id, upload);
    await writeFile(upload.file, "", { mode: 0o600 });
  }
  if (body.offset !== upload.received) throw invalid(say({ id: "q7ex0tk5", defaultMessage: "Part of the file went missing on the way. Start the upload again." }));
  if (upload.received + bytes.length > upload.total) throw invalid(say({ id: "f9bhhzao", defaultMessage: "The file is bigger than it said it was. Start the upload again." }));
  await appendFile(upload.file, bytes);
  upload.received += bytes.length;
  upload.done = upload.received === upload.total;
  return { uploadId: upload.id, received: upload.received, upload: upload.done ? { id: upload.id, name: upload.name, size: upload.size } : null };
}

// ─────────────────────────────────────────────────────────── routes

function runOf(ctx: RouteContext, siteId: string, runId: string): Run {
  const run = importsOf(ctx.services).runs.get(runId);

  if (!run || run.siteId !== siteId) throw notFound(say({ id: "pd7kaiu9", defaultMessage: "That import isn't known here. It may have finished before the app restarted — its report is still on the import screen." }));
  return run;
}

export const importRoutes: Pick<RouteTable, ImportRouteKey> = {
  "POST /api/sites/:siteId/import/upload": async (c, ctx) => {
    const site = await siteOf(c, ctx);

    return receiveChunk(importsOf(ctx.services), site.id, await v.body(c, uploadChunkBody));
  },
  "POST /api/sites/:siteId/import/inspect": async (c, ctx) => {
    const site = await siteOf(c, ctx);
    const { source } = await v.body(c, inspectBody);
    const service = importsOf(ctx.services);
    const empty = { posts: null, pages: null, media: null, comments: null };

    try {
      const wpSource = sourceFor(service, site.id, source);
      const look = await inspectWordPress(wpSource, "url" in wpSource ? { fetch: fetchFor(ctx.options.mode) } : {});
      const privateHost = source.kind === "address" && ctx.options.mode === "local" && (await isPrivateHost(source.address));

      // An export file read whole is kept, so the plan doesn't read it again.
      if (look.site) service.reads.set(readKey(site.id, source), { wp: look.site, at: Date.now(), privateHost: false });
      return {
        ok: true,
        kind: source.kind,
        title: look.title,
        siteUrl: look.siteUrl,
        counts: look.counts,
        ...(look.builderPages !== undefined ? { builderPages: look.builderPages } : {}),
        signedIn: look.signedIn,
        notes: privateHost ? [speak(LOCAL_NOTE)] : [],
      } satisfies ImportInspection;
    } catch (error) {
      const clean = scrub(error, source.kind === "address" ? source.password : undefined);
      const problem = problemOf(clean, source);

      if (!problem) throw clean;
      return { ok: false, kind: source.kind, title: "", siteUrl: "", counts: empty, signedIn: false, notes: [], problem: spoken(problem) } satisfies ImportInspection;
    }
  },
  "POST /api/sites/:siteId/import/plan": async (c, ctx) => {
    const site = await siteOf(c, ctx);
    const body = await v.body(c, planBody);
    const secret = body.source.kind === "address" ? body.source.password : undefined;

    try {
      const read = await readSite(importsOf(ctx.services), ctx.options.mode, site.id, body.source);
      const { plan, questions } = await settledPlan(site, read.wp, body.answers ?? {});

      return planView(read, plan, questions, body.source.kind);
    } catch (error) {
      const clean = scrub(error, secret);
      const problem = problemOf(clean, body.source);

      // Not a 401: that would tell the app its own session ended.
      throw problem ? new GalleyError("invalid", problem.said, problem.detail) : clean;
    }
  },
  "POST /api/sites/:siteId/import/run": async (c, ctx) => {
    const site = await siteOf(c, ctx);
    const body = await v.body(c, planBody);

    return startRun(ctx, site, body.source, body.answers ?? {});
  },
  "GET /api/sites/:siteId/import/runs/:runId": async (c, ctx) => runOf(ctx, (await siteOf(c, ctx)).id, c.req.param("runId") ?? "").status,
  "POST /api/sites/:siteId/import/runs/:runId/cancel": async (c, ctx) => {
    const run = runOf(ctx, (await siteOf(c, ctx)).id, c.req.param("runId") ?? "");

    if (run.status.state === "running") {
      run.controller.abort();
      // i18n: Where a WordPress import stands after someone pressed Stop, before it has stopped.
      const stopping = say({ id: "n1efb34v", defaultMessage: "Stopping — what has arrived is kept…" });

      run.status.message = speak(stopping);
    }
    return run.status;
  },
  "GET /api/sites/:siteId/import/report": async (c, ctx) => {
    const site = await siteOf(c, ctx);
    const stored = await loadReport(importsOf(ctx.services), site.id);

    if (!stored) return { report: null };
    return { report: { ...stored.view, standing: await standingNow(site, stored.view) } };
  },
  "POST /api/sites/:siteId/import/rebuild": async (c, ctx) => {
    const site = await siteOf(c, ctx);
    const { path } = await v.body(c, rebuildBody);
    const stored = await loadReport(importsOf(ctx.services), site.id);

    if (!stored) throw notFound(say({ id: "bstehi9g", defaultMessage: "There's no import report for this site yet." }));
    return startRebuild(ctx, site, stored, path);
  },
  "GET /api/sites/:siteId/import/rebuild-all": async (c, ctx) => rebuildPlan(ctx, await siteOf(c, ctx)),
  "POST /api/sites/:siteId/import/rebuild-all": async (c, ctx) => {
    const site = await siteOf(c, ctx);
    const { paths } = await v.body(c, rebuildAllBody);
    const stored = await loadReport(importsOf(ctx.services), site.id);

    if (!stored) throw notFound(say({ id: "bstehi9g", defaultMessage: "There's no import report for this site yet." }));
    const settings = await ctx.services.settings.get();

    if (!settings.secrets.some((secret) => secret.name === "anthropic" && secret.configured)) throw new GalleyError("unconfigured", say({ id: "w4z5i93c", defaultMessage: "Connect the assistant in Settings first; rebuilding pages needs it." }));
    return startRebuildAll(ctx, site, stored, paths);
  },
  "GET /api/sites/:siteId/import/rebuild-all/:jobId": async (c, ctx) => {
    const site = await siteOf(c, ctx);
    const queue = importsOf(ctx.services).rebuilds.get(c.req.param("jobId") ?? "");

    if (!queue || queue.siteId !== site.id) throw notFound(say({ id: "m9e3henx", defaultMessage: "That rebuild isn't known here." }));
    return queue.status;
  },
  "POST /api/sites/:siteId/import/rebuild-all/:jobId/cancel": async (c, ctx) => {
    const site = await siteOf(c, ctx);
    const queue = importsOf(ctx.services).rebuilds.get(c.req.param("jobId") ?? "");

    if (!queue || queue.siteId !== site.id) throw notFound(say({ id: "m9e3henx", defaultMessage: "That rebuild isn't known here." }));
    queue.stop = true;
    if (queue.current) await ctx.services.agent.cancel(site.id, queue.current.threadId).catch(() => undefined);
    return queue.status;
  },
};
