// @vitest-environment happy-dom
/**
 * The list of themes. A row shows its one main action, Use, and keeps the
 * rest (make a theme from it, export) in a row menu. Every theme bundled
 * with the app says so in the same words, never in the product's name.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { byText, click, renderApp, settle, startServer, until, type Rendered } from "./harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

function row(name: string): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>(".theme-list__row")].find((element) => element.querySelector(".theme-list__name")?.textContent === name);
  if (!found) throw new Error(`No row for ${name}`);
  return found;
}

async function openThemes(): Promise<void> {
  const server = await startServer({ mode: "local" });
  page = await renderApp(server, "/settings/themes");
  await until(() => expect(document.querySelectorAll(".theme-list__row").length).toBeGreaterThan(1));
  await settle();
}

describe("the list of themes", () => {
  it("shows one action on a row and keeps the others in its menu", async () => {
    await openThemes();
    const plate = row("Plate");
    const shown = [...plate.querySelectorAll("button")].filter((button) => button.getAttribute("aria-haspopup") !== "menu").map((button) => button.textContent?.trim());
    expect(shown).toEqual(["Use"]);

    await click(plate.querySelector('button[aria-haspopup="menu"]'));
    const items = [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map((item) => item.textContent?.trim());
    expect(items).toEqual(["Make a theme from this one", "Export"]);

    await click(byText(document, '[role="menuitem"]', "Make a theme from this one"));
    await until(() => expect(document.querySelector(".theme-editor")).not.toBeNull());
  });

  it("says every theme bundled with the app comes with it", async () => {
    await openThemes();
    const notes = [...document.querySelectorAll(".theme-list__note")].map((note) => note.textContent ?? "");
    expect(notes.length).toBeGreaterThan(3);
    for (const note of notes) expect(note).toMatch(/Comes with the app$/);
    expect(document.body.textContent).not.toContain("By Galley");
  });
});
