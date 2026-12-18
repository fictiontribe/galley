// Flat-glob (`*.md`) collections automatically fall back to suffix filenames
// (`about.fr.md`) when the site's i18n strategy is `"folder"`, while nested
// (`**/*.md`) collections continue using folder layout (`fr/about.md`).
import type Anthropic from "@anthropic-ai/sdk";
import { afterEach, describe, expect, it } from "vitest";
import { createSettingsService } from "../../src/ai/settings";
import { createI18nService, detectSlugLocale, normalizeI18nConfig } from "../../src/i18n";
import { createEventBus } from "../../src/site";
import { cleanupAll, disposeAll, openSite, tempDir, writeTree } from "../site/helpers";

afterEach(async () => {
  await disposeAll();
  cleanupAll();
});

interface FlatGlobFixtureOptions {
  collections: Array<Record<string, unknown>>;
  files: Record<string, string>;
  localizedSlugs?: Record<string, string | null>;
}

async function makeFixture(options: FlatGlobFixtureOptions) {
  const root = tempDir("galley-i18n-flat-glob-");

  writeTree(root, {
    "package.json": JSON.stringify({ name: "flat-glob", dependencies: { astro: "^5.0.0" } }),
    "astro.config.mjs": "import { defineConfig } from 'astro/config';\nexport default defineConfig({});\n",
    "galley.config.json": JSON.stringify({
      name: "Flat Glob Site",
      framework: "astro",
      collections: options.collections,
      i18n: {
        defaultLocale: "en",
        locales: [
          { code: "en", label: "English" },
          { code: "fr", label: "Français" },
          { code: "pt-BR", label: "Português (Brasil)", prefix: "pt-br" },
        ],
        strategy: "folder",
        prefixDefaultLocale: false,
        localizeSlugs: true,
      },
    }),
    ...options.files,
  });

  const { site } = await openSite(root);
  const home = tempDir("galley-i18n-flat-home-");
  const events = createEventBus();
  const settings = createSettingsService({ home, env: { PATH: process.env.PATH, HOME: home } });

  await settings.setSecret("anthropic", "sk-ant-api03-test-key-0123456789abcdef");

  const fakeClient = {
    messages: {
      create: async (params: { messages: Array<{ content: string }> }) => {
        const prompt = String(params.messages[0]?.content ?? "");
        const slugMatch = /Source URL slug: "([^"]+)"/.exec(prompt);
        const sourceSlug = slugMatch?.[1] ?? "";
        const segMatch = /Segments JSON:\n([\s\S]+)$/.exec(prompt);
        const segments = segMatch ? (JSON.parse(segMatch[1]!) as Array<{ id: string; text: string }>) : [];
        const proposed = sourceSlug && options.localizedSlugs && sourceSlug in options.localizedSlugs ? options.localizedSlugs[sourceSlug]! : null;

        return {
          usage: { input_tokens: 300, output_tokens: 140 },
          content: [
            {
              type: "text",
              text: JSON.stringify({
                localizedSlug: proposed,
                segments: segments.map((seg) => ({ id: seg.id, text: `FR: ${seg.text}` })),
              }),
            },
          ],
        };
      },
    },
  } as unknown as Anthropic;

  const service = createI18nService({
    settings,
    events,
    client: fakeClient,
    env: { PATH: process.env.PATH, GALLEY_AI_CREDIT_MILLICENTS: "250" },
  });

  async function waitForJob(jobId: string) {
    let current = service.translationStatus(jobId)!;

    for (let i = 0; i < 400 && current.job.state === "running"; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      current = service.translationStatus(jobId) ?? current;
    }
    return current;
  }

  return { root, site, service, waitForJob };
}

describe("i18n flat-glob collection suffix fallback", () => {
  it("translates a flat *.md collection using suffix filenames with full discovery, manifest linking, and updates", async () => {
    const { site, service, waitForJob } = await makeFixture({
      collections: [
        {
          id: "pages",
          label: "Pages",
          singular: "page",
          kind: "entries",
          path: "src/content/pages",
          pattern: "*.md",
          format: "markdown",
          url: "/{slug}/",
          create: true,
        },
      ],
      files: {
        "src/content/pages/about.md": "---\ntitle: About\n---\n\nWe build websites.\n",
        "src/content/pages/contact.md": "---\ntitle: Contact\n---\n\nWrite to us.\n",
      },
      localizedSlugs: {
        about: "a-propos",
      },
    });

    const plan = await service.planTranslation(site, {
      paths: ["src/content/pages/about.md", "src/content/pages/contact.md"],
      targetLocales: ["fr"],
    });

    expect(plan.items.map((item) => [item.sourcePath, item.targetPath])).toEqual([
      ["src/content/pages/about.md", "src/content/pages/about.fr.md"],
      ["src/content/pages/contact.md", "src/content/pages/contact.fr.md"],
    ]);

    const started = await service.startTranslation(site, {
      paths: ["src/content/pages/about.md"],
      targetLocales: ["fr"],
      translateSlugs: true,
    });
    const final = await waitForJob(started.job.id);

    expect(final.job.state).toBe("done");
    expect(final.items[0]?.jobState).toBe("translated");
    expect(final.items[0]?.writtenPath).toBe("src/content/pages/a-propos.fr.md");
    expect(final.items[0]?.writtenUrl).toBe("/fr/a-propos/");

    const written = await site.readEntry("src/content/pages/a-propos.fr.md");

    expect(written.data.title).toBe("FR: About");
    expect(written.slug).toBe("a-propos.fr");

    const overview = await service.overview(site);

    expect(overview.totalSourcePages).toBe(2);
    const aboutRow = overview.pages.find((page) => page.sourcePath === "src/content/pages/about.md");

    expect(aboutRow?.variants.fr?.state).toBe("translated");
    expect(aboutRow?.variants.fr?.path).toBe("src/content/pages/a-propos.fr.md");
    expect(aboutRow?.variants.fr?.url).toBe("/fr/a-propos/");

    const detail = await service.entryDetail(site, "src/content/pages/a-propos.fr.md");

    expect(detail.isDefault).toBe(false);
    expect(detail.locale).toBe("fr");
    expect(detail.sourcePath).toBe("src/content/pages/about.md");
    expect(detail.localizedSlug).toBe("a-propos");
    expect(detail.outdated).toBe(false);

    // Editing source marks the suffix translation outdated, and re-translating updates it in place.
    await site.updateEntry("src/content/pages/about.md", [{ op: "set", path: ["title"], value: "About our studio" }], { origin: "user" });
    const outdated = await service.entryDetail(site, "src/content/pages/a-propos.fr.md");

    expect(outdated.outdated).toBe(true);

    const rerun = await service.startTranslation(site, {
      paths: ["src/content/pages/about.md"],
      targetLocales: ["fr"],
      mode: "missing_and_outdated",
    });
    const rerunFinal = await waitForJob(rerun.job.id);

    expect(rerunFinal.job.state).toBe("done");
    expect(rerunFinal.items[0]?.writtenPath).toBe("src/content/pages/a-propos.fr.md");
    expect((await site.readEntry("src/content/pages/a-propos.fr.md")).data.title).toBe("FR: About our studio");

    service.dispose();
  });

  it("uses folder layout for nested **/*.md collections and suffix layout for flat *.md collections on the same site", async () => {
    const { site, service, waitForJob } = await makeFixture({
      collections: [
        {
          id: "pages",
          label: "Pages",
          singular: "page",
          kind: "entries",
          path: "src/content/pages",
          pattern: "**/*.md",
          format: "markdown",
          url: "/{slug}/",
          create: true,
        },
        {
          id: "blog",
          label: "Blog",
          singular: "post",
          kind: "entries",
          path: "src/content/blog",
          pattern: "*.md",
          format: "markdown",
          url: "/blog/{slug}/",
          create: true,
        },
      ],
      files: {
        "src/content/pages/about.md": "---\ntitle: About\n---\n\nWe build websites.\n",
        "src/content/blog/hello.md": "---\ntitle: Hello\n---\n\nFirst post.\n",
        "src/content/blog/notes.md": "---\ntitle: Notes\n---\n\nField notes.\n",
        "src/content/blog/notes.fr.md": "---\ntitle: Notes FR\n---\n\nNotes de terrain.\n",
      },
      localizedSlugs: {
        about: "a-propos",
        hello: "bonjour",
      },
    });

    // Pre-existing unlinked suffix file in flat blog collection is recognized as French, not a new English source.
    const initialOverview = await service.overview(site);

    expect(initialOverview.totalSourcePages).toBe(3);
    const notesRow = initialOverview.pages.find((page) => page.sourcePath === "src/content/blog/notes.md");

    expect(notesRow?.variants.fr?.state).toBe("translated");
    expect(notesRow?.variants.fr?.path).toBe("src/content/blog/notes.fr.md");

    const started = await service.startTranslation(site, {
      paths: ["src/content/pages/about.md", "src/content/blog/hello.md"],
      targetLocales: ["fr"],
      translateSlugs: true,
    });
    const final = await waitForJob(started.job.id);

    expect(final.job.state).toBe("done");
    const bySource = Object.fromEntries(final.items.map((item) => [item.sourcePath, item]));

    expect(bySource["src/content/pages/about.md"]?.writtenPath).toBe("src/content/pages/fr/a-propos.md");
    expect(bySource["src/content/blog/hello.md"]?.writtenPath).toBe("src/content/blog/bonjour.fr.md");
    expect(bySource["src/content/blog/hello.md"]?.writtenUrl).toBe("/fr/blog/bonjour/");

    // Manual entry creation also respects each collection's effective layout, including hyphenated locale prefixes.
    const manualBlog = await service.createEntry(site, {
      sourcePath: "src/content/blog/hello.md",
      targetLocale: "pt-BR",
      localizedSlug: "ola",
    });

    expect(manualBlog.path).toBe("src/content/blog/ola.pt-br.md");
    expect(manualBlog.url).toBe("/pt-br/blog/ola/");

    const manualPage = await service.createEntry(site, {
      sourcePath: "src/content/pages/about.md",
      targetLocale: "pt-BR",
      localizedSlug: "sobre",
    });

    expect(manualPage.path).toBe("src/content/pages/pt-br/sobre.md");
    expect(manualPage.url).toBe("/pt-br/sobre/");

    service.dispose();
  });

  it("recognizes suffix-named slugs when folder strategy has no matching folder prefix", () => {
    const config = normalizeI18nConfig({
      defaultLocale: "en",
      locales: [
        { code: "en", label: "English" },
        { code: "fr", label: "Français" },
        { code: "pt-BR", label: "Português (Brasil)", prefix: "pt-br" },
      ],
      strategy: "folder",
    });

    expect(detectSlugLocale("about.fr", config)).toEqual({ locale: "fr", baseSlug: "about", isDefault: false });
    expect(detectSlugLocale("ola.pt-br", config)).toEqual({ locale: "pt-BR", baseSlug: "ola", isDefault: false });
    expect(detectSlugLocale("fr/about", config)).toEqual({ locale: "fr", baseSlug: "about", isDefault: false });
  });
});
