/**
 * Pre-flight writeability checks before calling the AI (0 credits spent when a
 * target entry cannot be written) and accurate job state/copy when 0 pages are
 * translated.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { afterEach, describe, expect, it } from "vitest";
import { createSettingsService } from "../../src/ai/settings";
import { createI18nService } from "../../src/i18n";
import { requireCallerForGuardedWork, withCaller } from "../../src/install/caller";
import { createEventBus } from "../../src/site";
import { cleanupAll, disposeAll, openSite, tempDir, writeTree } from "../site/helpers";

afterEach(async () => {
  requireCallerForGuardedWork(false);
  await disposeAll();
  cleanupAll();
});

interface FixtureOptions {
  collections: Array<Record<string, unknown>>;
  files: Record<string, string>;
  aiShouldThrow?: boolean;
  i18n?: Record<string, unknown>;
}

async function makeFixture(options: FixtureOptions) {
  const root = tempDir("galley-i18n-preflight-");

  writeTree(root, {
    "package.json": JSON.stringify({ name: "probe", dependencies: { astro: "^5.0.0" } }),
    "astro.config.mjs": "import { defineConfig } from 'astro/config';\nexport default defineConfig({});\n",
    "galley.config.json": JSON.stringify({
      name: "Probe",
      framework: "astro",
      collections: options.collections,
      i18n: options.i18n ?? {
        defaultLocale: "en",
        locales: [
          { code: "en", label: "English" },
          { code: "fr", label: "Français" },
        ],
        strategy: "folder",
        prefixDefaultLocale: false,
        localizeSlugs: true,
      },
    }),
    ...options.files,
  });

  const { site } = await openSite(root);
  const home = tempDir("galley-i18n-home-");
  const events = createEventBus();
  const settings = createSettingsService({ home, env: { PATH: process.env.PATH, HOME: home } });

  await settings.setSecret("anthropic", "sk-ant-api03-test-key-0123456789abcdef");

  let aiCalls = 0;
  const fakeClient = {
    messages: {
      create: async (params: { messages: Array<{ content: string }> }) => {
        aiCalls += 1;
        if (options.aiShouldThrow) {
          throw Object.assign(new Error("upstream 503"), { status: 503 });
        }
        const prompt = String(params.messages[0]?.content ?? "");
        const match = /Segments JSON:\n([\s\S]+)$/.exec(prompt);
        const segments = match ? (JSON.parse(match[1]!) as Array<{ id: string; text: string }>) : [];

        return {
          usage: { input_tokens: 400, output_tokens: 180 },
          content: [
            {
              type: "text",
              text: JSON.stringify({
                localizedSlug: null,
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

  return {
    root,
    site,
    settings,
    service,
    getAiCalls: () => aiCalls,
    waitForJob,
  };
}

describe("i18n translation pre-flight writeability and failure status", () => {
  it("refuses an unmatched collection pattern before calling the AI and reports 0 translated without Proof copy", async () => {
    const { site, settings, service, getAiCalls, waitForJob } = await makeFixture({
      collections: [
        {
          id: "pages",
          label: "Pages",
          singular: "page",
          kind: "entries",
          path: "src/content/pages",
          pattern: "about.md",
          format: "markdown",
          url: "/{slug}/",
          create: true,
        },
      ],
      files: {
        "src/content/pages/about.md": "---\ntitle: About\n---\n\nWe build websites.\n",
      },
    });

    const started = await service.startTranslation(site, {
      paths: ["src/content/pages/about.md"],
      targetLocales: ["fr"],
      translateSlugs: true,
    });
    const final = await waitForJob(started.job.id);
    const usage = await settings.usage();

    expect(getAiCalls()).toBe(0);
    expect(final.actualInputTokens).toBe(0);
    expect(final.actualOutputTokens).toBe(0);
    expect(final.actualUsd).toBe(0);
    expect(final.actualCredits).toBe(0);
    expect(usage.today.requests).toBe(0);

    expect(final.items[0]?.jobState).toBe("failed");
    expect(final.items[0]?.reason).toBe("That address can't be used for a page. Use plain words without slashes.");

    expect(final.job.state).toBe("error");
    expect(final.job.detail).toBe("0 of 1 translated. Nothing was added to Proof.");
    expect(final.job.detail).not.toContain("Ready to review in Proof");

    service.dispose();
  });

  it("refuses a non-creatable collection before calling the AI and spends 0 credits", async () => {
    const { site, settings, service, getAiCalls, waitForJob } = await makeFixture({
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
          create: false,
        },
      ],
      files: {
        "src/content/pages/about.md": "---\ntitle: About\n---\n\nWe build websites.\n",
      },
    });

    const started = await service.startTranslation(site, {
      paths: ["src/content/pages/about.md"],
      targetLocales: ["fr"],
      translateSlugs: false,
    });
    const final = await waitForJob(started.job.id);
    const usage = await settings.usage();

    expect(getAiCalls()).toBe(0);
    expect(final.actualCredits).toBe(0);
    expect(usage.today.requests).toBe(0);
    expect(final.items[0]?.jobState).toBe("failed");
    expect(final.items[0]?.reason).toBe("New items can't be added to Pages from here.");
    expect(final.job.state).toBe("error");
    expect(final.job.detail).toBe("0 of 1 translated. Nothing was added to Proof.");

    service.dispose();
  });

  it("refuses held-below-build code/layout writes before calling the AI and spends 0 credits", async () => {
    const { site, settings, service, getAiCalls, waitForJob } = await makeFixture({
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
      ],
      files: {
        "src/content/pages/about.md": "---\ntitle: About\nlayout: ../../layouts/Base.astro\n---\n\nWe build websites.\n",
      },
    });

    requireCallerForGuardedWork(true);
    const started = await withCaller({ accountId: "owner-1", role: "owner" }, () =>
      service.startTranslation(site, {
        paths: ["src/content/pages/about.md"],
        targetLocales: ["fr"],
        translateSlugs: true,
      })
    );
    const final = await waitForJob(started.job.id);
    const usage = await settings.usage();

    expect(getAiCalls()).toBe(0);
    expect(final.actualCredits).toBe(0);
    expect(usage.today.requests).toBe(0);
    expect(final.items[0]?.jobState).toBe("failed");
    expect(final.items[0]?.reason).toContain("Outside build mode");
    expect(final.job.state).toBe("error");
    expect(final.job.detail).toBe("0 of 1 translated. Nothing was added to Proof.");

    service.dispose();
  });

  it("refuses an existing target file conflict when slug translation is off before calling the AI", async () => {
    const { site, settings, service, getAiCalls, waitForJob } = await makeFixture({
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
      ],
      files: {
        "src/content/pages/about.md": "---\ntitle: About\n---\n\nWe build websites.\n",
        "src/content/pages/company.md": "---\ntitle: Company\n---\n\nOur company.\n",
        "src/content/pages/fr/about.md": "---\ntitle: Entreprise\n---\n\nNotre entreprise.\n",
        "galley/i18n/manifest.json": JSON.stringify({
          version: 1,
          links: {
            "src/content/pages/fr/about.md": {
              key: "company",
              sourcePath: "src/content/pages/company.md",
              locale: "fr",
              sourceHash: "stale",
              sourceSlug: "company",
              localizedSlug: "about",
              updatedAt: "2026-01-01T00:00:00.000Z",
            },
          },
        }),
      },
    });

    const started = await service.startTranslation(site, {
      paths: ["src/content/pages/about.md"],
      targetLocales: ["fr"],
      translateSlugs: false,
    });
    const final = await waitForJob(started.job.id);
    const usage = await settings.usage();

    expect(getAiCalls()).toBe(0);
    expect(final.actualCredits).toBe(0);
    expect(usage.today.requests).toBe(0);
    expect(final.items[0]?.jobState).toBe("failed");
    expect(final.items[0]?.reason).toBe("A page with that address already exists. Choose a different name.");
    expect(final.job.state).toBe("error");
    expect(final.job.detail).toBe("0 of 1 translated. Nothing was added to Proof.");

    service.dispose();
  });

  it("only calls the AI for writable items in a mixed batch and marks done when at least one succeeds", async () => {
    const { site, settings, service, getAiCalls, waitForJob } = await makeFixture({
      collections: [
        {
          id: "locked",
          label: "Locked pages",
          singular: "page",
          kind: "entries",
          path: "src/content/locked",
          pattern: "about.md",
          format: "markdown",
          url: "/{slug}/",
          create: true,
        },
        {
          id: "blog",
          label: "Posts",
          singular: "post",
          kind: "entries",
          path: "src/content/blog",
          pattern: "**/*.md",
          format: "markdown",
          url: "/blog/{slug}/",
          create: true,
        },
      ],
      files: {
        "src/content/locked/about.md": "---\ntitle: About\n---\n\nWe build websites.\n",
        "src/content/blog/launch.md": "---\ntitle: Launch\n---\n\nWe launched today.\n",
      },
    });

    const started = await service.startTranslation(site, {
      paths: ["src/content/locked/about.md", "src/content/blog/launch.md"],
      targetLocales: ["fr"],
      translateSlugs: false,
    });
    const final = await waitForJob(started.job.id);
    const usage = await settings.usage();

    expect(getAiCalls()).toBe(1);
    expect(usage.today.requests).toBe(1);

    const bySource = Object.fromEntries(final.items.map((item) => [item.sourcePath, item]));

    expect(bySource["src/content/locked/about.md"]?.jobState).toBe("failed");
    expect(bySource["src/content/blog/launch.md"]?.jobState).toBe("translated");
    expect(final.job.state).toBe("done");
    expect(final.job.detail).toBe("1 of 2 translated. Ready to review in Proof.");

    service.dispose();
  });

  it("finishes with error state and accurate detail when the AI call itself fails for all items", async () => {
    const { site, service, getAiCalls, waitForJob } = await makeFixture({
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
      ],
      files: {
        "src/content/pages/about.md": "---\ntitle: About\n---\n\nWe build websites.\n",
      },
      aiShouldThrow: true,
    });

    const started = await service.startTranslation(site, {
      paths: ["src/content/pages/about.md"],
      targetLocales: ["fr"],
      translateSlugs: false,
    });
    const final = await waitForJob(started.job.id);

    expect(getAiCalls()).toBe(1);
    expect(final.items[0]?.jobState).toBe("failed");
    expect(final.job.state).toBe("error");
    expect(final.job.detail).toBe("0 of 1 translated. Nothing was added to Proof.");

    service.dispose();
  });
});
