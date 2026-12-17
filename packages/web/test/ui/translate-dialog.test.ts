// @vitest-environment happy-dom
/**
 * TranslateDialog renders a failed translation job (state: "error", 0 pages
 * translated) with its accurate detail line, 0 spent, the failed items list and
 * refusal reason, and a Close button — never a Proof review button or a generic
 * error screen replacing the item list.
 */
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RawIntlProvider } from "react-intl";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { I18nLocaleSummary, TranslationJobStatus, TranslationPlan } from "@galley/core/i18n/types";
import { currentIntl } from "@/lib/intl";

const apiMock = vi.fn();

vi.mock("@/lib/api", () => ({
  api: (...args: unknown[]) => apiMock(...args),
}));

vi.mock("@/lib/credits", () => ({
  useManagedAi: () => ({ managed: true, disabled: false, manageUrl: null }),
}));

const { TranslateDialog } = await import("@/features/i18n/TranslateDialog");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LOCALES: I18nLocaleSummary[] = [
  { code: "en", label: "English", prefix: "en", direction: "ltr", isDefault: true, translated: 1, outdated: 0, missing: 0, total: 1, percent: 100, urlPattern: "/…" },
  { code: "fr", label: "Français", prefix: "fr", direction: "ltr", isDefault: false, translated: 0, outdated: 0, missing: 1, total: 1, percent: 0, urlPattern: "/fr/…" },
];

const PLAN: TranslationPlan = {
  mode: "all",
  model: "claude-sonnet-4-5",
  connected: true,
  creditMillicents: 250,
  translateSlugs: true,
  items: [
    {
      sourcePath: "src/content/pages/about.md",
      targetPath: "src/content/pages/fr/about.md",
      collection: "pages",
      title: "About",
      targetLocale: "fr",
      targetLabel: "Français",
      state: "missing",
      sourceSlug: "about",
      localizedSlug: "about",
      sourceWords: 12,
      totalSegments: 2,
      tmHits: 0,
      segmentsToTranslate: 2,
      estimatedInputTokens: 500,
      estimatedOutputTokens: 200,
      estimatedUsd: 0.01,
      estimatedCredits: 4,
      needsAi: true,
    },
  ],
  totalItems: 1,
  requests: 1,
  tmOnlyItems: 0,
  sourceWords: 12,
  totalSegments: 2,
  tmHits: 0,
  segmentsToTranslate: 2,
  tmSavedTokens: 0,
  tmSavedUsd: 0,
  tmSavedCredits: 0,
  estimatedInputTokens: 500,
  estimatedOutputTokens: 200,
  estimatedUsd: 0.01,
  estimatedCredits: 4,
  requiresConfirmation: false,
  note: "",
};

const FAILED_STATUS: TranslationJobStatus = {
  job: {
    id: "job-1",
    kind: "i18n",
    label: "Translating · 1 page",
    state: "error",
    progress: 1,
    detail: "0 of 1 translated. Nothing was added to Proof.",
    siteId: "site-1",
    startedAt: Date.now() - 1000,
    finishedAt: Date.now(),
  },
  model: PLAN.model,
  creditMillicents: 250,
  completed: 1,
  total: 1,
  requests: 1,
  actualInputTokens: 0,
  actualOutputTokens: 0,
  actualUsd: 0,
  actualCredits: 0,
  tmReusedSegments: 0,
  items: [
    {
      ...PLAN.items[0]!,
      jobState: "failed",
      reason: "That address can't be used for a page. Use plain words without slashes.",
    },
  ],
};

let root: Root;

beforeEach(() => {
  apiMock.mockReset();
  const container = document.createElement("div");

  document.body.replaceChildren(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
});

describe("TranslateDialog failed zero-translated job", () => {
  it("shows the failed item list, refusal reason, 0 credits spent, and Close button without a Proof link", async () => {
    apiMock.mockImplementation(async (route: string) => {
      if (route === "POST /api/sites/:siteId/i18n/translate/plan") return PLAN;
      if (route === "POST /api/sites/:siteId/i18n/translate") return FAILED_STATUS;
      throw new Error(`Unexpected route: ${route}`);
    });

    await act(async () => {
      root.render(
        h(
          RawIntlProvider,
          { value: currentIntl() },
          h(
            MemoryRouter,
            null,
            h(TranslateDialog, {
              siteId: "site-1",
              open: true,
              onClose: () => undefined,
              locales: LOCALES,
              paths: ["src/content/pages/about.md"],
              scopeLabel: "About",
            }),
          ),
        ),
      );
    });

    const startButton = [...document.querySelectorAll("button")].find((button) => button.textContent?.includes("Translate 1 page"));

    expect(startButton).toBeDefined();

    await act(async () => {
      startButton!.click();
    });

    const text = document.body.textContent ?? "";

    expect(text).toContain("0 of 1 translated. Nothing was added to Proof.");
    expect(text).toContain("Spent: 0 credits");
    expect(text).toContain("About · Français (fr)");
    expect(text).toContain("That address can't be used for a page. Use plain words without slashes.");
    expect(text).toContain("Failed");
    expect(text).toContain("Close");
    expect(text).not.toContain("Ready to review in Proof");
    expect(text).not.toContain("Review 1 translation in Proof");
    expect(text).not.toContain("Couldn’t run translation");
    expect(document.querySelector(".i18n-progress--error")).not.toBeNull();
    expect(document.querySelector(".i18n-progress__detail--error")?.textContent).toBe("0 of 1 translated. Nothing was added to Proof.");
  });
});
