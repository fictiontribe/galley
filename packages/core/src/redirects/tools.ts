/**
 * The assistant's (and MCP's) view of the redirects: inspect, validate,
 * trace, add and remove redirect rules, keeping the host's derived redirect
 * file (`public/_redirects`, `vercel.json`) in step automatically when safe.
 */
import { z } from "zod";
import { GalleyError } from "../errors";
import { plural, quoted } from "../ai/tools/labels";
import { defineTool, ok, READ_ONLY, refuse, type AssistantTool } from "../ai/tools/types";
import { recordSettings } from "../site/settings-records";
import type { SiteModel, SiteService } from "../types";
import { hashContent } from "../workspace/files";
import { notReadReason, writeRefusal } from "../workspace/policy";
import { checkRedirects, hostUsage } from "./check";
import { planDerived, safeToWrite } from "./derived";
import { readList, serializeList, type ReadList } from "./file";
import { asGeneratedRedirects } from "./generated";
import { HOST_INFO, REDIRECT_STATUSES } from "./info";
import { derivedPath, hostOf, isGeneratedHost, listFileOf, slashStyleOf } from "./locate";
import { canonicalOrder } from "./match";
import { isAbsoluteUrl, isWildcard, lookupKey } from "./path";
import { siteRoutes } from "./routes";
import { traceAddress } from "./trace";
import type { Redirect, RedirectStatus } from "./types";
import { SOURCE_LANGUAGE } from "../app-language";
import { withLanguage } from "../messages/language";
import { english, englishOf, say } from "../messages/said";

/** The assistant and MCP clients read English: the checks' sentences are said in it here, whatever the person's language. */
function inEnglish<T>(run: () => T): T {
  return withLanguage({ language: SOURCE_LANGUAGE, installDefault: null }, run);
}

async function loadRedirectsFile(site: SiteService, model: SiteModel) {
  const file = listFileOf(model);
  // The settings name the list. A secrets file named there is not opened: the answer goes to the assistant and to an MCP client.
  const notRead = notReadReason(file);
  const text = notRead ? null : await site.readFile(file).catch(() => null);
  // The assistant's and an MCP client's sentence, in English (notReadReason).
  const read: ReadList = notRead ? { ok: false, problem: english(notRead), redirects: [] } : text ? readList(text.content) : { ok: true, redirects: [] };

  return { file, notRead, text, read };
}

async function ensureRedirectsWritable(site: SiteService, model: SiteModel): Promise<SiteModel> {
  const file = listFileOf(model);

  if (!writeRefusal(file, model.writable, "content")) return model;
  const config = (await site.readConfig().catch(() => null)) ?? {};

  if (!config.redirects) {
    const saved = await recordSettings(site, { kind: "redirects-list" });

    if (!writeRefusal(listFileOf(saved), saved.writable, "content")) return saved;
  }
  throw new GalleyError("forbidden", say({ id: "fsheezu6", defaultMessage: "The redirects list ({file}) isn't one of the files this site lets the app change. Add it to the writable files in the site settings." }, { file }), file);
}

async function syncDerivedHostFile(site: SiteService, model: SiteModel, list: Redirect[]): Promise<string | null> {
  const host = hostOf(model).id;

  if (!isGeneratedHost(host)) return null;
  const path = derivedPath(host, model);

  if (notReadReason(path)) return null;
  const routes = await siteRoutes(site, model);

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const current = await site.readFile(path).catch(() => null);
    const plan = planDerived({
      host,
      path,
      current: current ? current.content : null,
      list: canonicalOrder(list),
      listFile: listFileOf(model),
      ...(host === "netlify" ? { force: (from: string) => !isWildcard(from) && !from.includes("?") && routes.page(from) !== null } : {}),
    });

    if (!safeToWrite(plan) || plan.next === null || plan.next === plan.current) return null;
    try {
      const next = plan.next;

      await asGeneratedRedirects(plan.path, () =>
        site.writeFile(plan.path, next, {
          origin: "agent",
          mode: "content",
          ...(plan.current !== null ? { baseHash: hashContent(plan.current) } : {}),
        })
      );
      return plan.path;
    } catch (error) {
      if (!(error instanceof GalleyError && error.code === "conflict") || attempt >= 2) throw error;
    }
  }
  return null;
}

const listRedirectsTool = defineTool({
  name: "list_redirects",
  title: "List the redirects",
  description:
    "List all redirect rules on the site (from, to, status, note) along with the redirects file path and host information. Results are paged: pass offset for more.",
  input: z.object({
    search: z.string().max(200).optional().describe("Only redirects whose from, to or note contains this text."),
    limit: z.number().int().min(1).max(200).optional().describe("How many redirects to return (default 50, at most 200)."),
    offset: z.number().int().min(0).optional(),
  }),
  mode: "any",
  effect: READ_ONLY,
  label: (input) => (input.search ? `Searching redirects for ${quoted(input.search)}` : "Listing the redirects"),
  async run(input, ctx) {
    const model = await ctx.site.model();
    const { file, text, read } = await loadRedirectsFile(ctx.site, model);
    const host = hostOf(model).id;
    const needle = input.search?.trim().toLowerCase();
    const matching = needle
      ? read.redirects.filter(
          (item) =>
            item.from.toLowerCase().includes(needle) ||
            item.to.toLowerCase().includes(needle) ||
            (item.note?.toLowerCase().includes(needle) ?? false)
        )
      : read.redirects;
    const offset = input.offset ?? 0;
    const limit = input.limit ?? 50;
    const page = matching.slice(offset, offset + limit);

    return ok(
      {
        file,
        exists: Boolean(text),
        ...(read.ok ? {} : { problem: englishOf(read.problem) }),
        total: read.redirects.length,
        filtered: matching.length,
        offset,
        host: host ? { id: host, name: HOST_INFO[host].name, file: isGeneratedHost(host) ? derivedPath(host, model) : null } : null,
        redirects: page,
        ...(matching.length > offset + page.length ? { more: `pass offset ${offset + page.length} for more` } : {}),
      },
      `Listed ${plural(matching.length, "redirect")}`
    );
  },
});

const addRedirectTool = defineTool({
  name: "add_redirect",
  title: "Add a redirect",
  description:
    "Add a redirect rule from an old path to a new path or URL, validating inputs, preventing self-loops and circular chains, and syncing the host's derived redirect file (such as public/_redirects or vercel.json) when safe. Pass replace: true to update an existing redirect with the same from path.",
  input: z.object({
    from: z.string().trim().min(1).max(2000).describe('The old path, starting with "/" (may end in "/*", e.g. "/old-blog/*").'),
    to: z.string().trim().min(1).max(2000).describe('The destination path starting with "/" or an https:// URL (may end in ":splat").'),
    status: z
      .union([z.literal(301), z.literal(302), z.literal(307), z.literal(308)])
      .optional()
      .describe("HTTP redirect status: 301 or 308 permanent, 302 or 307 temporary. Default 301."),
    note: z.string().trim().max(500).optional().describe("Optional short note explaining why the redirect exists."),
    replace: z.boolean().optional().describe("Replace an existing redirect with the same from path. Default false."),
  }),
  mode: "any",
  effect: { readOnly: false, destructive: false, idempotent: false, openWorld: false },
  label: (input) => `Adding redirect from ${quoted(input.from)}`,
  async run(input, ctx) {
    const from = input.from.trim();
    const to = input.to.trim();
    const status: RedirectStatus = input.status ?? 301;

    if (!from.startsWith("/")) return refuse("The old address (`from`) must start with “/”.");
    if (/\s/.test(from)) return refuse("The old address (`from`) can't contain spaces. Write spaces as %20.");
    if (from.includes("*") && !from.endsWith("/*")) return refuse("A wildcard in `from` must end the address, as in “/blog/*”.");
    if (!to.startsWith("/") && !isAbsoluteUrl(to)) return refuse("The new address (`to`) must start with “/” or “https://”.");
    if (!REDIRECT_STATUSES.includes(status)) return refuse("The redirect status must be 301, 302, 307 or 308.");
    if (!isAbsoluteUrl(to) && lookupKey(from) === lookupKey(to)) {
      return refuse(`“${from}” can't redirect to itself (“${to}”).`);
    }

    let model = await ctx.site.model();
    const loaded = await loadRedirectsFile(ctx.site, model);

    if (loaded.notRead) return refuse(loaded.notRead);
    if (!loaded.read.ok) {
      return refuse(`${englishOf(loaded.read.problem)} Fix the redirects file first, then try again. Nothing was changed.`);
    }

    const fromKey = lookupKey(from);
    const existingIndex = loaded.read.redirects.findIndex((item) => lookupKey(item.from) === fromKey);

    if (existingIndex >= 0 && !input.replace) {
      const existing = loaded.read.redirects[existingIndex]!;

      return refuse(
        `There is already a redirect from “${existing.from}” to “${existing.to}” (${existing.status}). Pass replace: true to update it.`
      );
    }

    const redirect: Redirect = {
      from,
      to,
      status,
      ...(input.note?.trim() ? { note: input.note.trim() } : {}),
    };
    const nextList = [...loaded.read.redirects];

    if (existingIndex >= 0) nextList[existingIndex] = redirect;
    else nextList.push(redirect);

    const routes = await siteRoutes(ctx.site, model);
    const host = hostOf(model).id;
    const issues = inEnglish(() => checkRedirects(nextList, { routes, host }));
    const targetIndex = existingIndex >= 0 ? existingIndex : nextList.length - 1;
    const newLoop = issues.find((issue) => issue.code === "loop" && issue.indices.includes(targetIndex));

    if (newLoop) {
      return refuse(`${newLoop.message} Nothing was changed.`);
    }

    model = await ensureRedirectsWritable(ctx.site, model);
    const file = listFileOf(model);
    const serialized = serializeList(nextList);

    await ctx.site.writeFile(file, serialized, {
      origin: "agent",
      mode: "content",
      ...(loaded.text ? { baseHash: loaded.text.hash } : {}),
    });

    const derivedFile = await syncDerivedHostFile(ctx.site, model, nextList);
    const warnings = issues
      .filter((issue) => issue.indices.includes(targetIndex))
      .slice(0, 10)
      .map((issue) => ({ code: issue.code, severity: issue.severity, message: issue.message, ...(issue.suggestion ? { suggestion: issue.suggestion } : {}) }));

    return ok(
      {
        action: existingIndex >= 0 ? "updated" : "added",
        file,
        redirect,
        count: nextList.length,
        ...(derivedFile ? { derivedFile } : {}),
        ...(warnings.length ? { warnings } : {}),
      },
      `${existingIndex >= 0 ? "Updated" : "Added"} redirect ${quoted(from)} → ${quoted(to)}`
    );
  },
});

const removeRedirectTool = defineTool({
  name: "remove_redirect",
  title: "Remove a redirect",
  description:
    "Remove a redirect rule by its from path and update the host's derived redirect file (such as public/_redirects or vercel.json) when safe.",
  input: z.object({
    from: z.string().trim().min(1).max(2000).describe('The old path of the redirect to remove, e.g. "/old-page/".'),
  }),
  mode: "any",
  effect: { readOnly: false, destructive: true, idempotent: true, openWorld: false },
  label: (input) => `Removing redirect from ${quoted(input.from)}`,
  async run(input, ctx) {
    let model = await ctx.site.model();
    const loaded = await loadRedirectsFile(ctx.site, model);

    if (loaded.notRead) return refuse(loaded.notRead);
    if (!loaded.read.ok) {
      return refuse(`${englishOf(loaded.read.problem)} Fix the redirects file first, then try again. Nothing was changed.`);
    }

    const from = input.from.trim();
    const key = lookupKey(from);
    const index = loaded.read.redirects.findIndex((item) => item.from === from || lookupKey(item.from) === key);

    if (index === -1) {
      return refuse(`There is no redirect for “${from}”. Run list_redirects to see the current rules.`);
    }

    const removed = loaded.read.redirects[index]!;
    const nextList = loaded.read.redirects.filter((_, i) => i !== index);

    model = await ensureRedirectsWritable(ctx.site, model);
    const file = listFileOf(model);
    const serialized = serializeList(nextList);

    await ctx.site.writeFile(file, serialized, {
      origin: "agent",
      mode: "content",
      ...(loaded.text ? { baseHash: loaded.text.hash } : {}),
    });

    const derivedFile = await syncDerivedHostFile(ctx.site, model, nextList);

    return ok(
      {
        removed,
        file,
        count: nextList.length,
        ...(derivedFile ? { derivedFile } : {}),
      },
      `Removed redirect ${quoted(removed.from)}`
    );
  },
});

const checkRedirectsTool = defineTool({
  name: "check_redirects",
  title: "Check the redirects",
  description:
    "Check the site's redirects (old addresses sent to new ones): duplicates, conflicts, chains, loops, old addresses that are still live pages, new addresses with nothing there, and the host's limits. Optionally trace up to 20 addresses to say where a visitor ends up. Use list_redirects, add_redirect and remove_redirect to inspect or manage rules — the app keeps the host's derived redirect file in step automatically.",
  input: z.object({ addresses: z.array(z.string().max(2000)).max(20).optional() }),
  mode: "any",
  effect: READ_ONLY,
  label: (input) => (input.addresses?.length ? `Trying ${plural(input.addresses.length, "address", "addresses")}` : "Checking the redirects"),
  async run(input, ctx) {
    const model = await ctx.site.model();
    const { file, text, read } = await loadRedirectsFile(ctx.site, model);
    const host = hostOf(model).id;
    const routes = await siteRoutes(ctx.site, model);
    const issues = inEnglish(() => checkRedirects(read.redirects, { routes, host }));
    const traces = (input.addresses ?? []).map((address) =>
      traceAddress(read.redirects, address, {
        siteHosts: [model.urls.production, model.urls.staging].filter((url): url is string => Boolean(url)).map((url) => new URL(url).hostname),
        trailingSlash: slashStyleOf(model),
        routes,
        host,
      })
    );

    return ok(
      {
        file,
        exists: Boolean(text),
        ...(read.ok ? {} : { problem: englishOf(read.problem) }),
        count: read.redirects.length,
        host: host ? { id: host, name: HOST_INFO[host].name, file: isGeneratedHost(host) ? derivedPath(host, model) : null } : null,
        usage: host ? inEnglish(() => hostUsage(read.redirects, host)) : null,
        issues: issues.slice(0, 50).map((issue) => ({
          code: issue.code,
          severity: issue.severity,
          message: issue.message,
          redirects: issue.indices.slice(0, 5).map((index) => read.redirects[index]).filter(Boolean),
          ...(issue.suggestion ? { suggestion: issue.suggestion } : {}),
        })),
        ...(traces.length
          ? {
              traces: traces.map((trace) => ({
                address: trace.input,
                final: trace.final,
                kind: trace.finalKind,
                ...(trace.finalTitle ? { title: trace.finalTitle } : {}),
                steps: trace.hops.map((hop) => `${hop.from} → ${hop.to} (${hop.status})`),
                loop: trace.loop,
                ...(trace.nearMiss ? { nearMiss: trace.nearMiss } : {}),
              })),
            }
          : {}),
      },
      issues.some((issue) => issue.severity === "error") ? `Checked ${plural(read.redirects.length, "redirect")} · found problems` : `Checked ${plural(read.redirects.length, "redirect")}`
    );
  },
});

export const REDIRECT_TOOLS: AssistantTool[] = [listRedirectsTool, addRedirectTool, removeRedirectTool, checkRedirectsTool];
