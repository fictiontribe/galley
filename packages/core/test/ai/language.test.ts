/**
 * The assistant and the person's language: the system prompt says how to
 * choose the language and to keep the assistant ungendered, each turn's
 * context names the person's language, and the cached system blocks stay the
 * same whatever that language is.
 */
import { describe, expect, it } from "vitest";
import { SYSTEM_PROMPT } from "../../src/ai/index";
import { contextText } from "../../src/ai/prompt";
import { withLanguage } from "../../src/messages/language";
import { createFakeSite } from "./helpers/fake-site";
import { harness } from "./helpers/env";
import { scriptedFetch, stream, testClient } from "./helpers/scripted-fetch";

const reply = (text: string) => stream({ content: [{ type: "text", text }], stop_reason: "end_turn" });

describe("the system prompt", () => {
  it("answers in the person's language unless they write in another, and never genders the assistant", () => {
    expect(SYSTEM_PROMPT).toContain("Reply in that language, unless the person writes to you in another one: then reply in theirs.");
    expect(SYSTEM_PROMPT).toContain("Never use gendered forms about yourself");
    expect(SYSTEM_PROMPT).toContain("In Russian and Ukrainian, say what you did impersonally («Изменено…», «Добавлено…»; «Змінено…», «Додано…»)");
    expect(SYSTEM_PROMPT).toContain("What you write into the site stays in the site's own language");
  });
});

describe("the turn's context", () => {
  const base = { mode: "content" as const, attachments: [] };

  it("names the person's language, with the app's words for Proof and Publish in it", () => {
    expect(contextText({ ...base, language: "ru" })).toContain("Language: Russian (ru). The app calls Proof «Проверка», Publish «Опубликовать»");
    expect(contextText({ ...base, language: "uk" })).toContain("Language: Ukrainian (uk). The app calls Proof «Вичитка»");
    expect(contextText({ ...base, language: "en" })).toContain("Language: English\n");
  });

  it("tells the pseudo-language as English, and says nothing when no language is given", () => {
    expect(contextText({ ...base, language: "en-XA" })).toContain("Language: English\n");
    expect(contextText(base)).not.toContain("Language:");
  });
});

describe("a turn", () => {
  it("carries the request's language in its context, while the cached system blocks are the same for every language", async () => {
    const script = scriptedFetch([reply("Готово."), reply("Done.")]);
    const site = createFakeSite();
    const h = harness({ client: testClient(script.fetch), site });
    const thread = await h.runtime.createThread(site.id);

    await withLanguage({ language: "ru", installDefault: null }, () => h.turn(thread.id, "Поменяй заголовок"));
    await withLanguage({ language: "en", installDefault: null }, () => h.turn(thread.id, "Change the heading"));

    const [russian, english] = script.requests.map((request) => request.body);
    expect(JSON.stringify(russian.system)).toBe(JSON.stringify(english.system));
    const lastUser = (body: { messages: Array<{ role: string; content: unknown }> }) => JSON.stringify(body.messages.filter((m) => m.role === "user").at(-1));
    expect(lastUser(russian)).toContain("Language: Russian (ru)");
    expect(lastUser(english)).toContain("Language: English");
  });
});
