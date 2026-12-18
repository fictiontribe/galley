// @vitest-environment happy-dom
/**
 * A post's own screen discards its work: Discard changes… in its top bar,
 * after a dialog that says what goes. A new post goes with the new files
 * only it uses, and files other work shares stay. An edited post goes back
 * to its live version, and a deletion is undone. A post in a scheduled
 * release is unscheduled first. Who may discard on Proof may discard here.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { byText, click, renderApp, startServer, until, type Rendered } from "../install/harness";

const LIVE = "src/content/blog/living-through-a-renovation.md";
const NEW = "src/content/blog/a-new-roof.md";
const OTHER = "src/content/blog/gutters.md";
const ROOF = "public/images/blog/roof.png";
const SHARED = "public/images/blog/shared.png";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

interface MockFiles {
  id: string;
  read(path: string, rev?: "base"): Buffer | null;
  write(path: string, bytes: Buffer | null): void;
}

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

async function siteOf(options: Parameters<typeof startServer>[0] = { mode: "local" }) {
  const server = await startServer(options);
  const site = [...server.backend.sites.values()][0] as unknown as MockFiles | undefined;
  if (!site) throw new Error("The mock has no sites");
  const call = async <T>(method: string, url: string, body?: unknown): Promise<T> => {
    const answer = await server.handle({ method, url, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: Buffer.from(JSON.stringify(body)) }) });
    expect(answer.status).toBe(200);
    return JSON.parse(String(answer.body)) as T;
  };
  return { server, site, call };
}

const post = (title: string, images: string[]) => Buffer.from(`---\ntitle: ${title}\ndate: 2026-12-01\n${images.map((image, index) => `${index === 0 ? "image" : "extra"}: ${image}`).join("\n")}\n---\n\nText.\n`);
const toolbar = () => document.querySelector<HTMLElement>(".app-toolbar")!;
const discardButton = () => byText<HTMLButtonElement>(toolbar(), "button", "Discard changes…");
const dialog = () => document.querySelector<HTMLElement>("dialog[open]");

async function confirmDiscard(confirm: string | RegExp): Promise<string> {
  await click(discardButton());
  await until(() => expect(dialog()).not.toBeNull());
  const text = dialog()!.textContent ?? "";
  await click(byText(dialog()!, "button", confirm));
  await until(() => expect(dialog()).toBeNull());
  return text;
}

describe("Discard changes… on a post's own screen", () => {
  it("takes a new post and the new file only it uses, and keeps the file other work shares", async () => {
    const { server, site } = await siteOf();
    site.write(ROOF, PNG);
    site.write(SHARED, PNG);
    site.write(NEW, post("A new roof", ["/images/blog/roof.png", "/images/blog/shared.png"]));
    site.write(OTHER, post("Gutters", ["/images/blog/shared.png"]));
    page = await renderApp(server, `/sites/${site.id}/edit?path=${encodeURIComponent(NEW)}`);
    await until(() => expect(discardButton()?.disabled).toBe(false));
    const said = await confirmDiscard(/^Discard$/);

    expect(said).toContain("Discard “A new roof”?");
    expect(said).toContain("It isn’t live, so it goes, with the 1 new file only it uses. 1 new file it shares with other work stays.");
    expect(site.read(NEW)).toBeNull();
    expect(site.read(ROOF)).toBeNull();
    expect(site.read(SHARED)).not.toBeNull();
    expect(site.read(OTHER)).not.toBeNull();
  });

  it("puts an edited post back to its live version", async () => {
    const { server, site } = await siteOf();
    site.write(LIVE, Buffer.from(site.read(LIVE)!.toString("utf8").replace("title:", "title: Edited\nold:")));
    page = await renderApp(server, `/sites/${site.id}/edit?path=${encodeURIComponent(LIVE)}`);
    await until(() => expect(discardButton()?.disabled).toBe(false));
    const said = await confirmDiscard(/^Discard$/);

    expect(said).toContain("It goes back to its live version.");
    expect(site.read(LIVE)!.equals(site.read(LIVE, "base")!)).toBe(true);
  });

  it("undoes a deletion, so the post is back as it is live", async () => {
    const { server, site, call } = await siteOf();
    await call("DELETE", `/api/sites/${site.id}/entry?path=${encodeURIComponent(LIVE)}`);
    page = await renderApp(server, `/sites/${site.id}/edit?path=${encodeURIComponent(LIVE)}`);
    await until(() => expect(document.body.textContent).toContain("This post is deleted."));
    await until(() => expect(discardButton()?.disabled).toBe(false));
    const said = await confirmDiscard("Bring it back");

    expect(said).toContain("The deletion is undone. It stays on the site as it is live now.");
    expect(site.read(LIVE)!.equals(site.read(LIVE, "base")!)).toBe(true);
  });

  it("refuses a post in a scheduled release until it is unscheduled", async () => {
    const { server, site, call } = await siteOf();
    site.write(LIVE, Buffer.from(site.read(LIVE)!.toString("utf8").replace("title:", "title: Edited\nold:")));
    const read = await call<{ version: string }>("GET", `/api/sites/${site.id}/entries/version?entry=${encodeURIComponent(LIVE)}`);
    await call("POST", `/api/sites/${site.id}/entries/schedule`, { entry: LIVE, expect: read.version, scheduledAt: new Date(Date.now() + 86_400_000).toISOString(), message: "Later" });
    page = await renderApp(server, `/sites/${site.id}/edit?path=${encodeURIComponent(LIVE)}`);
    await until(() => expect(byText(toolbar(), "button", "Reschedule…")).not.toBeNull());

    expect(discardButton()?.disabled).toBe(true);
    expect(discardButton()?.title).toBe("It is in a scheduled release. Unschedule it first, then discard its changes.");
  });

  it("is there for whoever may discard on Proof: a contributor too, beside the note that editors and owners publish", async () => {
    const { server, site } = await siteOf({ mode: "hosted", setup: "done", role: "contributor" });
    site.write(LIVE, Buffer.from(site.read(LIVE)!.toString("utf8").replace("title:", "title: Edited\nold:")));
    page = await renderApp(server, `/sites/${site.id}/edit?path=${encodeURIComponent(LIVE)}`);
    await until(() => expect(discardButton()).not.toBeNull());

    expect(byText(toolbar(), "button", /^Publish$/)).toBeNull();
    expect(toolbar().textContent).toContain("Only editors and owners publish posts.");
  });
});
