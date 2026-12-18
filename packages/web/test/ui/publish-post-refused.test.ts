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
