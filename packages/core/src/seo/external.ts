/**
 * The two parts of the audit that look beyond the content: links to other
 * sites that no longer answer (off unless asked for — it makes requests to
 * those sites, so it goes slowly, a few at a time, with a cap), and what an
 * AI agent receives for one page.
 */
import { PRODUCT } from "../brand";
import { createGuardedFetch } from "../forms/net";
import { guardedWorkNeedsCaller } from "../install/caller";
import { speak } from "../messages/language";
import { say, type Said } from "../messages/said";
import type { SiteService } from "../types";
import { readContentPage } from "./content";
import { finding } from "./finding";
import { localizeFacts, parsePage } from "./html";
import { findRenderSource } from "./render";
import type { AgentView, Finding } from "./types";

export interface ExternalOptions {
  /** Most distinct addresses to try. Default 50. */
  limit?: number;
  concurrency?: number;
  timeoutMs?: number;
  /** Server mode: hosted installs guard outbound link checks against private/loopback/link-local addresses. */
  mode?: "local" | "hosted";
  /** Test seam. */
  fetch?: typeof fetch;
}

/** Every distinct http(s) link to another site, with the pages it is on. */
async function externalLinks(site: SiteService): Promise<Map<string, Array<{ path: string; url: string | null; title?: string }>>> {
  const model = await site.model();
  const out = new Map<string, Array<{ path: string; url: string | null; title?: string }>>();
  const own = new Set([model.urls.production, model.urls.staging].filter((u): u is string => Boolean(u)).map((u) => new URL(u).host));

  for (const collection of model.collections) {
    const list = await site.listEntries(collection.id).catch(() => null);

    for (const item of list?.items ?? []) {
      const page = readContentPage(await site.readEntry(item.path), collection);

      for (const link of page.links) {
        if (!/^https?:\/\//i.test(link.href)) continue;
        let host: string;

        try {
          host = new URL(link.href).host;
        } catch {
          continue;
        }
        if (own.has(host) || /(^|\.)example\.(com|org|net)$/.test(host)) continue;
        const key = link.href.split("#")[0]!;
        const pages = out.get(key) ?? [];

        if (!pages.some((p) => p.path === page.path)) pages.push({ path: page.path, url: page.url, ...(page.title ? { title: page.title.value } : {}) });
        out.set(key, pages);
      }
    }
  }
  return out;
}

/** Links to other sites that answer 404/410 or not at all. HEAD first, GET when HEAD isn't allowed. */
export async function checkExternalLinks(site: SiteService, options: ExternalOptions = {}): Promise<{ checked: number; total: number; findings: Finding[] }> {
  const hosted = options.mode === "hosted" || guardedWorkNeedsCaller();
  const guarded = !options.fetch && hosted ? createGuardedFetch() : null;
  const doFetch = options.fetch ?? fetch;
  const links = [...(await externalLinks(site)).entries()];
  const limit = options.limit ?? 50;
  const chosen = links.slice(0, limit);
  const findings: Finding[] = [];
  let next = 0;
  const timeoutMs = options.timeoutMs ?? 8_000;
  const headers = { "user-agent": `${PRODUCT.name}-link-check/1.0 (a site owner checking their own links)` };

  const requestStatus = async (url: string, method: "HEAD" | "GET"): Promise<number> => {
    if (guarded) {
      const response = await guarded(
        url,
        { method, headers },
        { allowHttp: true, allowCrossHostRedirects: true, maxRedirects: 5, timeoutMs, maxBytes: 1024 * 1024 }
      );

      return response.status;
    }
    const response = await doFetch(url, { method, redirect: "follow", signal: AbortSignal.timeout(timeoutMs), headers });

    return response.status;
  };

  const one = async (url: string): Promise<{ status: number | null }> => {
    try {
      let status = await requestStatus(url, "HEAD");

      if (status === 405 || status === 501 || status === 403) status = await requestStatus(url, "GET");
      return { status };
    } catch {
      return { status: null };
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(options.concurrency ?? 3, chosen.length) }, async () => {
      while (next < chosen.length) {
        const [url, pages] = chosen[next++]!;
        const { status } = await one(url);

        if (status !== null && status !== 404 && status !== 410) continue;
        for (const page of pages) {
          findings.push(
            finding("link-external-dead", {
              path: page.path,
              url: page.url,
              ...(page.title ? { pageTitle: page.title } : {}),
              key: url,
              evidence: {
                value: url,
                note: speak(
                  status === null
                    ? /* i18n: Search & AI, under the finding about a link to another site that no longer answers. */ say({ id: "mjrjqih3", defaultMessage: "The other site didn't answer (it may be down, or gone)." })
                    : /* i18n: Search & AI, under the finding about a link to another site that no longer answers: what that site answered (HTTP 404 “not found”, or 410 “gone”). */ say({ id: "bnp0rsob", defaultMessage: "{answer, select, missing {The other site answered “not found”.} other {The other site answered “gone”.}}" }, { answer: status === 404 ? "missing" : "gone" }),
                ),
              },
            })
          );
        }
      }
    })
  );
  return { checked: chosen.length, total: links.length, findings };
}

const AGENT_TEXT_CHARS = 12_000;

/** What an agent reading the page receives: its markdown version when one is served, else its text with scripts off. */
export async function agentView(site: SiteService, urlPath: string): Promise<AgentView> {
  const model = await site.model();
  const source = await findRenderSource(site, model, 0);
  const finish = (kind: AgentView["kind"], from: Said, text: string): AgentView => ({ url: urlPath, kind, from: speak(from), text: text.length > AGENT_TEXT_CHARS ? `${text.slice(0, AGENT_TEXT_CHARS).trimEnd()}…` : text, truncated: text.length > AGENT_TEXT_CHARS });

  if (source) {
    const page = await source.get(urlPath);

    if (page && page.status < 400 && /html/.test(page.type)) {
      const facts = localizeFacts(parsePage(page.body), source.base);
      const twin = facts.links.find((link) => link.rel === "alternate" && link.type === "text/markdown");

      if (twin) {
        const href = new URL(twin.href, `http://local.invalid${urlPath}`).pathname;
        const markdown = await source.get(href);

        if (markdown && markdown.status === 200 && !/html/.test(markdown.type)) {
          // i18n: Search & AI, where what an AI agent reads came from, inside “The page’s own markdown version: {from}.” {href} is the markdown copy's address; {source} names what was read, such as “the running preview (your unpublished changes included)”.
          return finish("markdown", say({ id: "nu36fdna", defaultMessage: "{href}, from {source}" }, { href, source: source.detail }), markdown.body);
        }
      }
      // i18n: Search & AI, where what an AI agent reads came from, inside “No markdown version, so this is the page’s text as sent, before any script runs — {from}.” {source} names what was read, such as “the running preview (your unpublished changes included)”.
      return finish("text", say({ id: "x6d9jatn", defaultMessage: "the page's text with scripts off, from {source}" }, { source: source.detail }), facts.text);
    }
  }
  const entry = await site.entryForUrl(urlPath);

  // i18n: Search & AI, where what an AI agent reads came from, inside “Read from {from}.”, when no page lives at the address asked about.
  if (!entry) return finish("content", say({ id: "qfiac94v", defaultMessage: "nothing: no page lives at this address" }), "");
  const collection = model.collections.find((c) => c.id === entry.collection);
  const page = collection ? readContentPage(await site.readEntry(entry.path), collection) : null;

  // i18n: Search & AI, where what an AI agent reads came from, inside “Read from {from}.”, when nothing rendered could be read.
  return finish("content", say({ id: "avuh4fqf", defaultMessage: "the content files (start the preview or build the site to see what is actually sent)" }), [page?.title?.value, page?.description?.value, page?.text].filter(Boolean).join("\n\n"));
}
