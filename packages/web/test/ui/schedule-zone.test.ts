// @vitest-environment happy-dom
/**
 * Scheduling a post: changing the time zone keeps the day while it can still
 * be picked there, and otherwise moves it to the nearest day that can, at a
 * time still to come, so the chosen day is never one the list doesn't have.
 */
import { afterEach, describe, expect, it } from "vitest";
import { byText, click, field, renderApp, startServer, until, type Rendered } from "../install/harness";

const POST = "src/content/blog/notes-from-a-site-visit.md";

interface MockFiles {
  id: string;
  read(path: string): Buffer | null;
  write(path: string, bytes: Buffer | null): void;
}

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
});

async function choose(select: HTMLSelectElement, value: string): Promise<void> {
  const { act } = await import("react");
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

const dialog = () => document.querySelector<HTMLDialogElement>("dialog[open]");
const select = (label: string) => field(dialog()!, label) as unknown as HTMLSelectElement;
const days = () => [...select("Day").options].map((option) => option.value);

describe("the time zone of a post's schedule", () => {
  it("moves a day that is already over in the new zone to the first day there, at a time still to come", async () => {
    const server = await startServer({ mode: "local" });
    const site = [...server.backend.sites.values()][0] as unknown as MockFiles;

    site.write(POST, Buffer.from(`${site.read(POST)!.toString("utf8")}\nOne more line.\n`));
    page = await renderApp(server, `/sites/${site.id}/edit?path=${encodeURIComponent(POST)}`);
    await until(() => expect(byText<HTMLButtonElement>(document, ".app-toolbar button", "Schedule…")?.disabled).toBe(false));
    await click(byText(document, ".app-toolbar button", "Schedule…"));
    await until(() => expect(select("Time zone")).not.toBeNull());

    // Pago Pago is 25 hours behind Kiritimati, so its first day is always over there.
    await choose(select("Time zone"), "Pacific/Pago_Pago");
    const behind = days()[0]!;

    await choose(select("Day"), behind);
    expect(select("Day").value).toBe(behind);
    await choose(select("Time zone"), "Pacific/Kiritimati");

    expect(days()).not.toContain(behind);
    expect(select("Day").value).toBe(days()[0]);
    expect(dialog()!.textContent).not.toContain("Pick a time at least a minute from now.");
  });
});
