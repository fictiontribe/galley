// @vitest-environment happy-dom
/**
 * A new entry's toast names it with the site's own noun, as the site writes
 * it, and only the toast's first letter is made a capital: “Post created”,
 * and a translation that puts the noun later keeps it in lower case.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { byText, click, field, renderApp, startServer, type, until, type Rendered } from "./harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

/** Creates a post, after showing the app with these translations, by id. */
async function createPost(translations?: Record<string, string>): Promise<void> {
  const server = await startServer({ mode: "local" });
  const id = [...server.backend.sites.keys()][0]!;
  page = await renderApp(server, `/sites/${id}/c/blog`);
  if (translations) {
    const intl = (await import(/* @vite-ignore */ "../../src/lib/intl")) as typeof import("../../src/lib/intl");
    intl.setCatalogForTests("ru", Object.fromEntries(Object.entries(translations).map(([key, message]) => [key, { message, source: "00000000" }])));
    const { act } = await import("react");
    await act(async () => void (await intl.showLanguage("ru")));
  }
  await until(() => expect(byText(document, "button", "New post")).not.toBeNull());
  await click(byText(document, "button", "New post"));
  await until(() => expect(field(document, "Title")).not.toBeNull());
  await type(field(document, "Title"), "Spring open day");
  await click(byText(document, "button", "Create post"));
}

describe("the toast after creating an entry", () => {
  it("capitalises the title, not the site's noun", async () => {
    await createPost();
    await until(() => expect(page?.text()).toContain("Post created"));
  });

  it("leaves the noun as the site writes it where a translation puts it after a colon", async () => {
    await createPost({ zcib6s9g: "Создано: {one}" });
    await until(() => expect(page?.text()).toContain("Создано: post"));
  });
});
