// @vitest-environment happy-dom
/**
 * Proof lists the pages and posts that wait to be published from their own
 * pages, each a link there, and its own Publish never touches them. A deleted
 * post opens from that list, from its collection and from site home, on its
 * own screen: what is live, read-only, with its Publish.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { byText, click, renderApp, startServer, until, type Rendered } from "../install/harness";

const ABOUT = "src/content/pages/about.md";
const POST = "src/content/blog/living-through-a-renovation.md";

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

async function localSite() {
  const server = await startServer({ mode: "local" });
  const site = [...server.backend.sites.values()][0] as unknown as MockFiles | undefined;
  if (!site) throw new Error("The local mock has no sites");
  const call = async <T>(method: string, url: string, body?: unknown): Promise<{ status: number; body: T }> => {
    const answer = await server.handle({ method, url, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: Buffer.from(JSON.stringify(body)) }) });
    return { status: answer.status, body: JSON.parse(String(answer.body)) as T };
  };
  return { server, site, call };
}

const waitingList = () => document.querySelector<HTMLElement>(".proof-posts");
const linkTo = (container: ParentNode, siteId: string, path: string) => container.querySelector<HTMLAnchorElement>(`a[href="/sites/${siteId}/edit?path=${encodeURIComponent(path)}"]`);

describe("Proof's list of pages that wait on their own pages", () => {
  it("lists an edited page with a working link, and Proof's Publish can't touch it", async () => {
    const { server, site, call } = await localSite();
    site.write(ABOUT, Buffer.from(site.read(ABOUT)!.toString("utf8").replace("title:", "title: Our studio\nold_title:")));
    page = await renderApp(server, `/sites/${site.id}/proof`);
    await until(() => expect(waitingList()?.textContent).toContain("Waiting on their own pages"));
    const link = linkTo(waitingList()!, site.id, ABOUT);

    expect(link).not.toBeNull();
    expect(waitingList()!.querySelectorAll("button")).toHaveLength(0);
    expect(document.querySelector(`.proof-row__select[data-path="${ABOUT}"]`)).toBeNull();
    expect((await call("POST", `/api/sites/${site.id}/publish`, { paths: [ABOUT], message: "Try" })).status).not.toBe(200);
    // The link opens the page's own screen, with its own Publish.
    await page.unmount();
    page = await renderApp(server, link!.getAttribute("href")!);
    await until(() => expect(document.querySelector(".app-toolbar")?.textContent).toContain("Our studio"));
    expect(byText(document.querySelector(".app-toolbar")!, "button", "Publish")).not.toBeNull();
  });
});

describe("a deleted post", () => {
  async function deleted() {
    const local = await localSite();
    const live = await local.call<{ title: string }>("GET", `/api/sites/${local.site.id}/entry?path=${encodeURIComponent(POST)}`);
    expect((await local.call("DELETE", `/api/sites/${local.site.id}/entry?path=${encodeURIComponent(POST)}`)).status).toBe(200);
    return { ...local, title: live.body.title };
  }

  it("opens from Proof on its own screen as what is live, read-only, and publishes from there", async () => {
    const { server, site, call, title } = await deleted();
    page = await renderApp(server, `/sites/${site.id}/proof`);
    await until(() => expect(linkTo(waitingList() ?? document, site.id, POST)).not.toBeNull());
    const row = linkTo(waitingList()!, site.id, POST)!.closest("li")!;

    expect(row.textContent).toContain("Deleted");
    expect(row.textContent).toContain(title);
    await page.unmount();
    page = await renderApp(server, linkTo(row, site.id, POST)!.getAttribute("href")!);
    await until(() => expect(document.body.textContent).toContain("This post is deleted."));
    expect(document.querySelector(".app-form")).toBeNull();
    const publish = byText<HTMLButtonElement>(document.querySelector(".app-toolbar")!, "button", "Publish")!;

    expect(publish.disabled).toBe(false);
    await click(publish);
    await until(() => expect(document.body.textContent).toContain("Comes off the site now"));
    const dialog = document.querySelector<HTMLElement>("dialog[open]")!;
    await until(() => expect(byText<HTMLButtonElement>(dialog, "button", /^Publish$/)?.disabled).toBe(false));
    await click(byText(dialog, "button", /^Publish$/));
    await until(() => expect(document.querySelector("dialog[open]")).toBeNull());
    expect((await call<{ posts: Array<{ entry: string }> }>("GET", `/api/sites/${site.id}/pending`)).body.posts.map((post) => post.entry)).not.toContain(POST);
    expect(site.read(POST)).toBeNull();
  });

  it("shows in its collection marked deleted, and site home opens it", async () => {
    const { server, site, title } = await deleted();
    page = await renderApp(server, `/sites/${site.id}/c/blog`);
    await until(() => expect(document.querySelector(".app-collection__deleted")).not.toBeNull());
    const deletedList = document.querySelector<HTMLElement>(".app-collection__deleted")!;

    expect(linkTo(deletedList, site.id, POST)?.textContent).toBe(title);
    expect(deletedList.textContent).toContain("Deleted");
    await page.unmount();
    page = await renderApp(server, `/sites/${site.id}`);
    await until(() => expect(document.body.textContent).toContain("Waiting to publish"));
    await until(() => expect(linkTo(document, site.id, POST)?.textContent).toBe("Open"));
  });
});
