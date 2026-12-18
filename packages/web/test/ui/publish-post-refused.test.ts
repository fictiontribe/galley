// @vitest-environment happy-dom
/**
 * A post that can't go live as it is, such as a page whose form isn't
 * published yet, says why as soon as its Publish dialog has read it, with
 * Publish off, rather than after Publish is pressed.
 */
import { afterEach, describe, expect, it } from "vitest";
import { byText, click, renderApp, startServer, until, type Rendered } from "../install/harness";

const POST = "src/content/blog/notes-from-a-site-visit.md";
const REFUSED = "This post uses the form “Get a quote”, which isn't published yet. Publish it from Proof first.";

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

const dialog = () => document.querySelector<HTMLDialogElement>("dialog[open]");
const toolbar = () => document.querySelector<HTMLElement>(".app-toolbar")!;

describe("a post that can't go live as it is", () => {
  it("says why in its Publish dialog before Publish is pressed, with Publish off", async () => {
    const server = await startServer({
      mode: "local",
      // As the server answers for a page whose own form isn't live.
      handlers: (handlers) => ({
        ...handlers,
        "GET /api/sites/:siteId/entries/version": async (request: unknown) => ({ ...((await handlers["GET /api/sites/:siteId/entries/version"]!(request)) as object), refused: REFUSED }),
      }),
    });
    const site = [...server.backend.sites.values()][0] as unknown as MockFiles;

    site.write(POST, Buffer.from(`${site.read(POST)!.toString("utf8")}\nOne more line.\n`));
    page = await renderApp(server, `/sites/${site.id}/edit?path=${encodeURIComponent(POST)}`);
    // The post's own buttons, once its screen has read it: Schedule… is only ever a post's.
    await until(() => expect(byText(toolbar(), "button", "Schedule…")).not.toBeNull());
    await until(() => expect(byText<HTMLButtonElement>(toolbar(), "button", "Publish")?.disabled).toBe(false));
    await click(byText(toolbar(), "button", "Publish"));
    await until(() => expect(dialog()?.querySelector(".publish-post__problem")?.textContent).toBe(REFUSED));

    expect(byText<HTMLButtonElement>(dialog()!, ".g-dialog__actions button", "Publish")?.disabled).toBe(true);
  });
});

describe("a page whose file waits in Proof", () => {
  it("points its own Publish and Schedule… to Proof", async () => {
    const server = await startServer({
      mode: "local",
      // As the server answers while the page moved with its folder and the content config that moves it waits: the page is the site's.
      handlers: (handlers) => ({
        ...handlers,
        "GET /api/sites/:siteId/pending": async (request: unknown) => {
          const pending = (await handlers["GET /api/sites/:siteId/pending"]!(request)) as { posts: Array<{ entry: string; file: { kind: string; change?: unknown } }>; site: { files: unknown[] } };
          const moved = pending.posts.find((post) => post.entry === POST);

          return { ...pending, posts: pending.posts.filter((post) => post !== moved), site: { ...pending.site, files: [...pending.site.files, ...(moved?.file.change ? [moved.file.change] : [])] } };
        },
      }),
    });
    const site = [...server.backend.sites.values()][0] as unknown as MockFiles;

    site.write(POST, Buffer.from(`${site.read(POST)!.toString("utf8")}\nOne more line.\n`));
    page = await renderApp(server, `/sites/${site.id}/edit?path=${encodeURIComponent(POST)}`);
    await until(() => expect(byText(toolbar(), "button", "Schedule…")).not.toBeNull());
    const publish = byText<HTMLButtonElement>(toolbar(), "button", "Publish")!;

    await until(() => expect(publish.title).toBe("This waits in Proof with the site's own changes. Publish it from Proof."));
    expect(publish.disabled).toBe(true);
    expect(byText<HTMLButtonElement>(toolbar(), "button", "Schedule…")?.title).toBe(publish.title);
  });
});
