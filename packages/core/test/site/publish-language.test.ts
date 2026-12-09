/**
 * Commit messages are written in the shared language (the install's
 * default), whoever publishes: the note made when nobody writes one, the
 * suggested note with and without the model, and a scheduled release's.
 */
import { afterEach, describe, expect, it } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import { describeChangeSet, deterministicSummary } from "../../src/ai/describe";
import { setCatalogForTests, withLanguage, type LanguageScope } from "../../src/messages/language";
import type { ChangeSet } from "../../src/types";
import { cleanupAll, disposeAll, HOME, makeSite, openSite } from "./helpers";

const FRENCH_PERSON: LanguageScope = { language: "fr", installDefault: "ru" };
const SPANISH_PERSON: LanguageScope = { language: "es", installDefault: "ru" };

afterEach(async () => {
  for (const language of ["ru", "fr", "es"] as const) setCatalogForTests(language, null);
  await disposeAll();
  cleanupAll();
});

describe("the language of a commit message", { timeout: 120_000 }, () => {
  it("is the install's default for a publish with no note, whoever publishes", async () => {
    setCatalogForTests("ru", {
      p3lju1w9: "{form, select, start {{verb, select, add {Добавить {names}} remove {Удалить {names}} other {Обновить {names}}}} other {{verb, select, add {добавить {names}} remove {удалить {names}} other {обновить {names}}}}}",
      ipso8tky: "Главная страница",
    });
    setCatalogForTests("fr", { p3lju1w9: "{form, select, start {Mettre à jour {names}} other {mettre à jour {names}}}", ipso8tky: "Page d’accueil" });
    const { site } = await openSite(makeSite());

    for (const [scope, heading] of [
      [FRENCH_PERSON, "Un"],
      [SPANISH_PERSON, "Dos"],
    ] as const) {
      await withLanguage(scope, async () => {
        await site.updateEntry(HOME, [{ op: "set", path: ["sections", 0, "heading"], value: heading }]);
        await site.publish();
      });
      const [latest] = await site.history(1);

      expect(latest?.message, scope.language).toBe("Обновить Главная страница");
    }
  });

  it("is the install's default for the suggested note, with or without the model, and English stays as it was", async () => {
    setCatalogForTests("ru", { irsik808: "Главная страница" });
    const changes: ChangeSet = {
      branch: "main",
      baseCommit: null,
      files: [{ path: "src/content/pages/index.md", url: "/", status: "modified", kind: "content", binary: false, additions: 1, deletions: 1, summary: "Изменён заголовок.", title: "Lowfield" }],
      totals: { files: 1, additions: 1, deletions: 1 },
    };
    const asked: string[] = [];
    const client = {
      messages: {
        create: async (request: { messages: Array<{ content: string }> }) => {
          asked.push(request.messages[0]!.content);
          throw new Error("offline");
        },
      },
    } as unknown as Anthropic;
    const deps = { client, record: async () => undefined, log: () => undefined };

    const french = await withLanguage(FRENCH_PERSON, () => describeChangeSet(changes, deps));
    const spanish = await withLanguage(SPANISH_PERSON, () => describeChangeSet(changes, deps));

    expect(french).toBe(withLanguage(SPANISH_PERSON, () => deterministicSummary(changes)));
    expect(spanish).toBe(french);
    expect(asked[0]).toContain('"what":"Главная страница"');
    expect(asked[0]).toMatch(/\nLanguage: Russian \(ru\)\..*Write the sentence in that language\.$/);
    expect(asked[1]).toBe(asked[0]);

    await describeChangeSet(changes, deps);
    expect(asked[2]).toBe(`These are the changes being published:\n${JSON.stringify([{ what: "Home page", kind: "content", status: "modified", summary: "Изменён заголовок." }])}`);
  });
});
