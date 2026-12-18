// @vitest-environment happy-dom
/**
 * Proof lists a post's scheduled release by the post's title, which links to
 * the post, with the new posts that go live with it. Unscheduling it says the
 * posts wait to be published from their own pages, not in Proof. Each of
 * its posts' Reschedule dialogs names the others that go live with it.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { byText, click, renderApp, startServer, until, type Rendered } from "../install/harness";

const POST = "src/content/blog/notes-from-a-site-visit.md";
const ANA = "src/content/team/ana-ruiz.md";

interface MockFiles {
  id: string;
  read(path: string): Buffer | null;
  write(path: string, bytes: Buffer | null): void;
}

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

/** The waiting post, naming a new team member as its author, scheduled with her for tomorrow. Then Proof, or the screen named. */
async function scheduledOnProof(screen = "proof"): Promise<string> {
  const server = await startServer({ mode: "local" });
  const site = [...server.backend.sites.values()][0] as unknown as MockFiles | undefined;
  if (!site) throw new Error("The local mock has no sites");
  site.write(ANA, Buffer.from("---\nname: Ana Ruiz\nrole: Site lead\nphoto: /images/team/nell-okafor.svg\n---\n\nAna runs the site visits.\n"));
  site.write(POST, Buffer.from(site.read(POST)!.toString("utf8").replace("author: nell-okafor", "author: ana-ruiz")));
  const call = async <T>(method: string, url: string, body?: unknown): Promise<T> => {
    const answer = await server.handle({ method, url, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: Buffer.from(JSON.stringify(body)) }) });
    expect(answer.status).toBe(200);
    return JSON.parse(String(answer.body)) as T;
  };
  const read = await call<{ version: string; together: Array<{ entry: string; version: string }> }>("GET", `/api/sites/${site.id}/entries/version?entry=${encodeURIComponent(POST)}`);
  expect(read.together.map((item) => item.entry)).toEqual([ANA]);
  await call("POST", `/api/sites/${site.id}/entries/schedule`, {
    entry: POST,
    expect: read.version,
    together: read.together.map((item) => ({ entry: item.entry, expect: item.version })),
    scheduledAt: new Date(Date.now() + 86_400_000).toISOString(),
    message: "The Mill Lane notes, with Ana",
  });
  page = await renderApp(server, `/sites/${site.id}/${screen}`);
  return site.id;
}

const row = () => [...document.querySelectorAll<HTMLElement>(".scheduled-item")].find((item) => item.textContent?.includes("Mill Lane"));

describe("a post's scheduled release on Proof", () => {
  it("is named by its posts' titles, each a link to its post, with its note under them", async () => {
    const siteId = await scheduledOnProof();
    await until(() => expect(row()).toBeDefined());
    const title = row()!.querySelector(".scheduled-item__title")!;

    expect(title.textContent).toBe("Notes from a site visit on Mill Lane and Ana Ruiz");
    expect([...title.querySelectorAll("a")].map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Notes from a site visit on Mill Lane", `/sites/${siteId}/edit?path=${encodeURIComponent(POST)}`],
      ["Ana Ruiz", `/sites/${siteId}/edit?path=${encodeURIComponent(ANA)}`],
    ]);
    expect(row()!.querySelector(".scheduled-item__note")?.textContent).toBe("The Mill Lane notes, with Ana");
  });

  it("says, once unscheduled, that its posts wait to be published from their own pages", async () => {
    await scheduledOnProof();
    await until(() => expect(row()).toBeDefined());
    await click(byText<HTMLButtonElement>(row()!, "button", "Unschedule"));

    await until(() => expect(document.body.textContent).toContain("“Notes from a site visit on Mill Lane” and “Ana Ruiz” won’t go live. They wait to be published from their own pages."));
    expect(document.body.textContent).not.toContain("stay in Proof");
  });
});

describe("a post's scheduled release on its own page", () => {
  const dialog = () => document.querySelector<HTMLDialogElement>("dialog[open]");
  const toolbar = () => document.querySelector<HTMLElement>(".app-toolbar")!;

  it("names, on a post sent along, the post that goes live with it", async () => {
    await scheduledOnProof(`edit?path=${encodeURIComponent(ANA)}`);
    await until(() => expect(byText<HTMLButtonElement>(toolbar(), "button", "Reschedule…")?.disabled).toBe(false));
    await click(byText(toolbar(), "button", "Reschedule…"));

    await until(() => expect(dialog()?.querySelector(".publish-post__now")?.textContent).toMatch(/^Now: .+, with “Notes from a site visit on Mill Lane”\.$/));
  });

  it("names, on the post it was scheduled from, the post sent along with it", async () => {
    await scheduledOnProof(`edit?path=${encodeURIComponent(POST)}`);
    await until(() => expect(byText<HTMLButtonElement>(toolbar(), "button", "Reschedule…")?.disabled).toBe(false));
    await click(byText(toolbar(), "button", "Reschedule…"));

    await until(() => expect(dialog()?.querySelector(".publish-post__now")?.textContent).toMatch(/^Now: .+, with “Ana Ruiz”\.$/));
  });
});
