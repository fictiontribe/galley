// @vitest-environment happy-dom
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RawIntlProvider } from "react-intl";
import { MemoryRouter } from "react-router-dom";
import { afterAll, describe, expect, it } from "vitest";
import type { FormListItem } from "@galley/core/api";
import { FormRow } from "@/features/forms/list/FormRow";
import { currentIntl, setCatalogForTests, showLanguage } from "@/lib/intl";

afterAll(() => void showLanguage("en"));

const ITEM: FormListItem = {
  id: "contact",
  path: "src/forms/contact.json",
  title: "Contact us",
  status: "clean",
  definition: { name: "Contact us", fields: [], submitLabel: "Send", destinations: [{ provider: "galley", settings: {} }, { provider: "webhook", settings: {} }], afterSubmit: [] },
  pages: [
    { path: "src/pages/about.md", title: "About" },
    { path: "src/pages/team.md", title: "Team" },
    { path: "src/pages/visit.md", title: "Visit" },
  ],
};

/** The text of one column of a form's row. */
function column(selector: string, unread: number): string {
  const html = renderToStaticMarkup(h(RawIntlProvider, { value: currentIntl() }, h(MemoryRouter, null, h(FormRow, { siteId: "s1", item: ITEM, unread, onDuplicate: () => undefined, onDelete: () => undefined }))));
  document.body.innerHTML = html;
  return document.querySelector(selector)?.textContent ?? "";
}

describe("a form's row", () => {
  it("lists where submissions go as the language lists them, spacing a Chinese “and” from a Latin-script name", async () => {
    expect(column(".kit-row__goes > span:last-child", 2)).toBe("Inbox · 2 unread and Webhook");
    setCatalogForTests("zh-Hans", { hfloieyq: { message: "收件箱", source: "00000000" }, axc799mv: { message: "{count, plural, other {# 条未读}}", source: "00000000" } });
    await showLanguage("zh-Hans");
    expect(column(".kit-row__goes > span:last-child", 2)).toBe("收件箱 · 2 条未读和 Webhook");
  });

  it("parts the pages a form is on as the language parts a list", async () => {
    await showLanguage("en");
    expect(column(".kit-row__used", 0)).toBe("Used on About, Team, Visit");
    setCatalogForTests("zh-Hans", { euyizsli: { message: "用于 {pages}", source: "00000000" } });
    await showLanguage("zh-Hans");
    expect(column(".kit-row__used", 0)).toBe("用于 About、Team、Visit");
  });
});
