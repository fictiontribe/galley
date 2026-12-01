/**
 * Multilingual / i18n tools in the shared tool registry (built-in assistant
 * and MCP): inspect configured languages and translation coverage, find
 * missing or out-of-sync translations, and read or update the site's
 * terminology glossary (`galley/i18n/glossary.json`).
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { plural, quoted } from "../ai/tools/labels";
import { defineTool, ok, READ_ONLY, refuse, type AssistantTool } from "../ai/tools/types";
import { I18N_GLOSSARY_PATH, readGlossary, writeGlossary } from "./glossary";
import { findLocale, isDefaultLocale } from "./locales";
import { readManifest } from "./manifest";
import { readMemory } from "./memory";
import { localizedEntryUrl } from "./slugs";
import { discoverSiteEntries, variantState } from "./translate";
import type { GlossaryTerm, TranslationState } from "./types";

const listLanguages = defineTool({
  name: "list_languages",
  title: "List the site's languages",
  description:
    "Show the site's configured languages, default locale, URL strategy (folder vs suffix, whether the default locale is prefixed, whether slugs are localized), and translation coverage counts per language.",
  input: z.object({}),
  mode: "any",
  effect: READ_ONLY,
  label: () => "Checking the site's languages",
  async run(_input, ctx) {
    const [manifest, memory, glossary] = await Promise.all([readManifest(ctx.site), readMemory(ctx.site), readGlossary(ctx.site)]);
    const discovered = await discoverSiteEntries(ctx.site, manifest);
    const { config, model } = discovered;
    const configured = Boolean(model.i18n && config.locales.length >= 2);
    const counts = new Map<string, { translated: number; outdated: number; missing: number }>();

    for (const locale of config.locales) {
      counts.set(locale.code.toLowerCase(), { translated: 0, outdated: 0, missing: 0 });
    }

    for (const src of discovered.sources) {
      const sourceEntry = configured ? await ctx.site.readEntry(src.summary.path).catch(() => null) : null;

      for (const locale of config.locales) {
        const key = locale.code.toLowerCase();
        const bucket = counts.get(key)!;

        if (isDefaultLocale(config, locale.code)) {
          bucket.translated += 1;
          continue;
        }
        const existing = discovered.variantsBySource.get(src.summary.path)?.get(key) ?? null;
        const state = sourceEntry ? variantState(sourceEntry, existing?.path ?? null, manifest) : existing ? "translated" : "missing";

        bucket[state] += 1;
      }
    }

    const total = discovered.sources.length;
    const languages = config.locales.map((locale) => {
      const isDef = isDefaultLocale(config, locale.code);
      const bucket = counts.get(locale.code.toLowerCase())!;
      const percent = total === 0 ? 100 : Math.round((bucket.translated / total) * 100);
      const urlPattern = isDef && !config.prefixDefaultLocale ? "/…" : `/${locale.prefix}/…`;

      return {
        code: locale.code,
        label: locale.label,
        prefix: locale.prefix,
        direction: locale.direction,
        isDefault: isDef,
        translated: bucket.translated,
        outdated: bucket.outdated,
        missing: bucket.missing,
        total,
        percent,
        urlPattern,
      };
    });

    return ok(
      {
        configured,
        defaultLocale: config.defaultLocale,
        strategy: config.strategy,
        prefixDefaultLocale: config.prefixDefaultLocale,
        localizeSlugs: config.localizeSlugs,
        totalSourcePages: total,
        glossaryTerms: glossary.terms.length,
        memoryEntries: memory.entries.length,
        languages,
      },
      `Found ${plural(languages.length, "language")}`
    );
  },
});

const translationStatus = defineTool({
  name: "translation_status",
  title: "Check translation status",
  description:
    "Show missing, out-of-sync (outdated) or translated entries across the site's configured languages. Filter by locale, collection, path or state (default: missing and outdated only so you can see what needs translating).",
  input: z.object({
    locale: z.string().max(40).optional().describe('Only this target language code or prefix, e.g. "es" or "fr".'),
    collection: z.string().max(100).optional().describe('Only entries in this collection id, e.g. "pages" or "blog".'),
    path: z.string().max(500).optional().describe("Only this source entry path (or one of its translated paths)."),
    state: z
      .enum(["needs_work", "missing", "outdated", "translated", "all"])
      .optional()
      .describe('Which translation states to include. Default "needs_work" (missing and outdated).'),
    limit: z.number().int().min(1).max(200).optional().describe("Maximum rows to return (default 50, at most 200)."),
  }),
  mode: "any",
  effect: READ_ONLY,
  label: (input) => (input.locale ? `Checking ${input.locale} translations` : "Checking translation status"),
  async run(input, ctx) {
    const manifest = await readManifest(ctx.site);
    const discovered = await discoverSiteEntries(ctx.site, manifest);
    const { config, model } = discovered;
    const configured = Boolean(model.i18n && config.locales.length >= 2);
    const nonDefaultLocales = config.locales.filter((loc) => !isDefaultLocale(config, loc.code));

    if (!configured || nonDefaultLocales.length === 0) {
      return ok(
        {
          configured: false,
          defaultLocale: config.defaultLocale,
          totalItems: 0,
          items: [],
          note: "This site only has one language configured, so there are no translations to check.",
        },
        "Only one language configured"
      );
    }

    let targetLocales = nonDefaultLocales;

    if (input.locale) {
      const matched = findLocale(config, input.locale);

      if (!matched) {
        return refuse(`“${input.locale}” isn't a configured language on this site. Configured languages: ${config.locales.map((l) => l.code).join(", ")}.`);
      }
      if (isDefaultLocale(config, matched.code)) {
        return refuse(`“${matched.code}” is the site's default language; ask for a target language such as ${nonDefaultLocales.map((l) => l.code).join(", ")}.`);
      }
      targetLocales = [matched];
    }

    let filterSourcePath: string | null = null;

    if (input.path) {
      const info = discovered.byPath.get(input.path);

      if (!info) {
        return refuse(`“${input.path}” isn't in a translatable collection on this site.`);
      }
      if (info.isDefault) {
        filterSourcePath = input.path;
      } else {
        const link = manifest.links[input.path];

        if (link && discovered.byPath.has(link.sourcePath)) {
          filterSourcePath = link.sourcePath;
        } else {
          const match = discovered.sources.find((s) => s.collection.id === info.collection.id && s.baseSlug.toLowerCase() === info.baseSlug.toLowerCase());

          filterSourcePath = match?.summary.path ?? input.path;
        }
      }
    }

    const wantedState = input.state ?? "needs_work";
    const matchesState = (state: TranslationState): boolean => {
      if (wantedState === "all") return true;
      if (wantedState === "needs_work") return state === "missing" || state === "outdated";
      return state === wantedState;
    };

    const rows: Array<{
      sourcePath: string;
      collection: string;
      title: string;
      sourceUrl: string | null;
      locale: string;
      state: TranslationState;
      targetPath: string | null;
      targetUrl: string | null;
      localizedSlug: string | null;
      updatedAt: string | null;
    }> = [];
    const summary = { translated: 0, outdated: 0, missing: 0 };

    for (const src of discovered.sources) {
      if (input.collection && src.collection.id !== input.collection) continue;
      if (filterSourcePath && src.summary.path !== filterSourcePath) continue;
      const sourceEntry = await ctx.site.readEntry(src.summary.path).catch(() => null);
      const sourceUrl = localizedEntryUrl(src.collection.url, src.baseSlug, config.defaultLocale, config) ?? src.summary.url;

      for (const locale of targetLocales) {
        const existing = discovered.variantsBySource.get(src.summary.path)?.get(locale.code.toLowerCase()) ?? null;
        const state = sourceEntry ? variantState(sourceEntry, existing?.path ?? null, manifest) : existing ? "translated" : "missing";

        summary[state] += 1;
        if (!matchesState(state)) continue;
        rows.push({
          sourcePath: src.summary.path,
          collection: src.collection.id,
          title: src.summary.title,
          sourceUrl,
          locale: locale.code,
          state,
          targetPath: existing?.path ?? null,
          targetUrl: existing ? localizedEntryUrl(src.collection.url, existing.localizedSlug, locale.code, config) : null,
          localizedSlug: existing?.localizedSlug ?? null,
          updatedAt: existing?.updatedAt ?? null,
        });
      }
    }

    const limit = input.limit ?? 50;
    const items = rows.slice(0, limit);

    return ok(
      {
        configured: true,
        defaultLocale: config.defaultLocale,
        filter: {
          ...(input.locale ? { locale: targetLocales[0]!.code } : {}),
          ...(input.collection ? { collection: input.collection } : {}),
          ...(filterSourcePath ? { path: filterSourcePath } : {}),
          state: wantedState,
        },
        summary,
        totalItems: rows.length,
        items,
        ...(rows.length > items.length ? { truncated: `showing ${items.length} of ${rows.length}; narrow by locale or collection, or raise limit` } : {}),
      },
      summary.missing + summary.outdated > 0
        ? `Checked translations · ${plural(summary.missing, "missing")}, ${plural(summary.outdated, "outdated")}`
        : "Checked translations · all up to date"
    );
  },
});

const listGlossary = defineTool({
  name: "list_glossary",
  title: "List the translation glossary",
  description:
    "Read the site's translation glossary (galley/i18n/glossary.json): brand terms, per-language preferred translations, do-not-translate entries, and translator notes.",
  input: z.object({
    search: z.string().max(200).optional().describe("Only terms whose text, translation or note contains this text."),
  }),
  mode: "any",
  effect: READ_ONLY,
  label: (input) => (input.search ? `Searching glossary for ${quoted(input.search)}` : "Reading the translation glossary"),
  async run(input, ctx) {
    const glossary = await readGlossary(ctx.site);
    const needle = input.search?.trim().toLowerCase();
    const terms = needle
      ? glossary.terms.filter(
          (item) =>
            item.term.toLowerCase().includes(needle) ||
            (item.note?.toLowerCase().includes(needle) ?? false) ||
            Object.values(item.translations ?? {}).some((value) => value.toLowerCase().includes(needle))
        )
      : glossary.terms;

    return ok(
      {
        file: I18N_GLOSSARY_PATH,
        count: terms.length,
        total: glossary.terms.length,
        terms,
      },
      `Read ${plural(terms.length, "glossary term")}`
    );
  },
});

const setGlossaryTerm = defineTool({
  name: "set_glossary_term",
  title: "Add or update a glossary term",
  description:
    "Add a new term or update an existing term in the site's translation glossary (galley/i18n/glossary.json). Use it to keep brand or product names verbatim across languages (doNotTranslate: true), or to record preferred per-language translations and translator notes.",
  input: z.object({
    term: z.string().trim().min(1).max(200).describe('The source term, e.g. "Galley" or "Proof".'),
    doNotTranslate: z.boolean().optional().describe("Keep this term verbatim in every language."),
    translations: z
      .record(z.string().min(1).max(40), z.string().trim().min(1).max(300))
      .optional()
      .describe('Preferred translations keyed by locale code, e.g. { "es": "Prueba", "fr": "Épreuve" }.'),
    note: z.string().trim().max(500).optional().describe("Optional context or guidance for translators."),
    id: z.string().trim().min(1).max(64).optional().describe("Existing term id to update. Omit to match case-insensitively by term or create a new entry."),
  }),
  mode: "any",
  effect: { readOnly: false, destructive: false, idempotent: true, openWorld: false },
  label: (input) => `Saving glossary term ${quoted(input.term)}`,
  async run(input, ctx) {
    const glossary = await readGlossary(ctx.site);
    const existingIndex = input.id
      ? glossary.terms.findIndex((item) => item.id === input.id)
      : glossary.terms.findIndex((item) => item.term.toLowerCase() === input.term.toLowerCase());
    const existing = existingIndex >= 0 ? glossary.terms[existingIndex]! : null;
    const mergedTranslations: Record<string, string> = { ...(existing?.translations ?? {}) };

    if (input.translations) {
      for (const [locale, value] of Object.entries(input.translations)) {
        const cleanLocale = locale.trim();
        const cleanValue = value.trim();

        if (cleanLocale && cleanValue) mergedTranslations[cleanLocale] = cleanValue;
      }
    }

    const doNotTranslate = input.doNotTranslate !== undefined ? input.doNotTranslate : existing?.doNotTranslate;
    const note = input.note !== undefined ? input.note.trim() : existing?.note;
    const saved: GlossaryTerm = {
      id: existing?.id ?? input.id ?? randomUUID().slice(0, 8),
      term: input.term.trim(),
      ...(doNotTranslate ? { doNotTranslate: true } : {}),
      ...(Object.keys(mergedTranslations).length ? { translations: mergedTranslations } : {}),
      ...(note ? { note } : {}),
    };
    const nextTerms = [...glossary.terms];

    if (existingIndex >= 0) nextTerms[existingIndex] = saved;
    else nextTerms.push(saved);

    await writeGlossary(ctx.site, { version: 1, terms: nextTerms }, { origin: "agent" });

    return ok(
      {
        action: existing ? "updated" : "added",
        file: I18N_GLOSSARY_PATH,
        term: saved,
        totalTerms: nextTerms.length,
      },
      `${existing ? "Updated" : "Added"} glossary term ${quoted(saved.term)}`
    );
  },
});

export const I18N_TOOLS: AssistantTool[] = [listLanguages, translationStatus, listGlossary, setGlossaryTerm];
