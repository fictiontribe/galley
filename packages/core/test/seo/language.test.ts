/**
 * Search & AI's report text is said in the language of whoever asked for the
 * report, when it is made; the crawler catalogue the site kit mirrors stays
 * English.
 */
import { afterEach, describe, expect, it } from "vitest";
import { setCatalogForTests, withLanguage } from "../../src/messages/language";
import { checkCatalogue, finding } from "../../src/seo/finding";
import { parsePage } from "../../src/seo/html";
import { imageRenderChecks } from "../../src/seo/rendered-checks";
import { CRAWLERS, crawlerStatus, summarizeCrawlers } from "../../src/seo/robots";
import { listOf } from "../../src/seo/words";

afterEach(() => setCatalogForTests("ru", null));

const inRussian = <T>(run: () => T): T => withLanguage({ language: "ru", installDefault: null }, run);

describe("Search & AI in the person's language", () => {
  it("says a finding's title, its reason and its source's name, and keeps who publishes the source as a name", () => {
    setCatalogForTests("ru", { uv422bzg: "Нет заголовка страницы", pqdjj72w: "Без заголовка страницу называют как придётся.", wau9gbar: "Google Search Central — заголовки" });
    const said = inRussian(() => finding("title-missing", { path: "a.md", url: "/a/" }));

    expect(said).toMatchObject({ title: "Нет заголовка страницы", why: "Без заголовка страницу называют как придётся.", source: { owner: "Google", label: "Google Search Central — заголовки" } });
    expect(inRussian(() => checkCatalogue()).find((check) => check.code === "title-missing")?.title).toBe("Нет заголовка страницы");
    expect(finding("title-missing", { path: "a.md" }).title).toBe("No page title");
  });

  it("names the crawlers in a report in the person's language, and the kit's catalogue in English", () => {
    setCatalogForTests("ru", { d3nczxjr: "Поисковый робот ChatGPT" });
    const statuses = inRussian(() => crawlerStatus(null));

    expect(statuses.find((status) => status.token === "OAI-SearchBot")?.label).toBe("Поисковый робот ChatGPT");
    expect(inRussian(() => summarizeCrawlers(statuses))[0]).toMatch(/^OpenAI: Поисковый робот ChatGPT /);
    expect(CRAWLERS.find((crawler) => crawler.token === "OAI-SearchBot")?.label).toBe("ChatGPT's search crawler");
  });

  it("joins a list as main's English did at each sentence, and through the language's own lists otherwise", () => {
    expect(listOf(["llms.txt", "llms-full.txt", "agent.md"])).toBe("llms.txt, llms-full.txt and agent.md");
    expect(listOf(["posts", "news", "events"], "every")).toBe("posts and news and events");
    expect(withLanguage({ language: "en-XA", installDefault: null }, () => listOf(["posts", "news", "events"], "every"))).toBe("posts and news and events");
    expect(withLanguage({ language: "fr", installDefault: null }, () => listOf(["llms.txt", "llms-full.txt", "agent.md"]))).toBe("llms.txt, llms-full.txt et agent.md");
    expect(withLanguage({ language: "zh-Hans", installDefault: null }, () => listOf(["llms.txt", "agent.md"]))).toBe("llms.txt 和 agent.md");
  });

  it("says which image a file-name alt is on as a sentence, and keeps the image as data for the assistant", async () => {
    const facts = parsePage('<html><body><img src="/images/loaves.png" alt="loaves.png" width="640" height="480"></body></html>');
    const check = () => imageRenderChecks({ urlPath: "/bread/", status: 200, facts, page: null }, new Map(), async () => null);

    setCatalogForTests("ru", { t0fl3a45: "Для {image}." });
    expect((await inRussian(check)).find((item) => item.code === "image-alt-filename")?.evidence).toEqual({ value: "loaves.png", image: "/images/loaves.png", note: "Для /images/loaves.png." });
    expect((await check()).find((item) => item.code === "image-alt-filename")?.evidence.note).toBe("For /images/loaves.png.");
  });
});
