/**
 * The percent beside a file being added to media is written by Intl: "42%"
 * in English, with the language's own no-break space before the sign in
 * French and Russian, so it never wraps away from its number.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RawIntlProvider } from "react-intl";
import { afterAll, describe, expect, it } from "vitest";
import { UploadList } from "@/features/media/UploadList";
import { currentIntl, setCatalogForTests, showLanguage } from "@/lib/intl";
import english from "@/locales/en.json";

afterAll(() => void showLanguage("en"));

const ADDING = Object.entries(english).find(([, entry]) => entry.message === "Adding {size}… {percent}")![0];
const uploading = () =>
  renderToStaticMarkup(createElement(RawIntlProvider, { value: currentIntl() }, createElement(UploadList, { tasks: [{ id: 1, name: "a.png", size: 2_516_582, state: "uploading", progress: 0.42 }], onDismiss: () => {} })))
    .replace(/<[^>]+>/g, " ")
    .replace(/[ \n]+/g, " ")
    .trim();

describe("the percent of an upload", () => {
  it("reads as English did", async () => {
    await showLanguage("en");
    expect(uploading()).toBe("a.png Adding 2.4 MB… 42%");
  });

  it("has the language's no-break space before the sign", async () => {
    setCatalogForTests("fr", { [ADDING]: { message: "Ajout de {size}… {percent}", source: "00000000" } });
    await showLanguage("fr");
    expect(uploading()).toMatch(/Ajout de 2,4\s?Mo… 42[  ]%$/);
    setCatalogForTests("ru", { [ADDING]: { message: "Добавление: {size}… {percent}", source: "00000000" } });
    await showLanguage("ru");
    expect(uploading()).toMatch(/Добавление: 2,4\s?МБ… 42[  ]%$/);
  });
});
