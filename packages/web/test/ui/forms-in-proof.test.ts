// @vitest-environment happy-dom
/**
 * The site kit's forms are the site's: an edited form waits in Proof with the
 * site's files, not as a post with its own Publish, and Proof's counts are
 * what waits there.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderApp, startServer, until, type Rendered } from "../install/harness";

const FORM = "src/content/forms/contact.json";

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

describe("an edited form", () => {
  it("waits in Proof with the site's files, and Proof's counts agree with what waits", async () => {
    const server = await startServer({ mode: "local" });
    const site = [...server.backend.sites.values()][0] as unknown as MockFiles | undefined;
    if (!site) throw new Error("The local mock has no sites");
    site.write(FORM, Buffer.from(site.read(FORM)!.toString("utf8").replace("Send message", "Send it")));
    const answer = await server.handle({ method: "GET", url: `/api/sites/${site.id}/pending`, headers: {} });
    const pending = JSON.parse(String(answer.body)) as { posts: Array<{ entry: string }>; site: { files: Array<{ path: string }>; totals: { files: number } } };

    expect(pending.posts.map((post) => post.entry)).not.toContain(FORM);
    expect(pending.site.files.map((file) => file.path)).toContain(FORM);
    page = await renderApp(server, `/sites/${site.id}/proof`);
    await until(() => expect(document.querySelector(`.proof-row__select[data-path="${FORM}"]`)).not.toBeNull());
    const count = String(pending.site.totals.files);

    expect(document.querySelectorAll(".proof-row__select")).toHaveLength(pending.site.totals.files);
    expect(document.querySelector(`nav.app-sidebar a[href="/sites/${site.id}/proof"] .g-nav__meta`)?.textContent).toBe(count);
  });
});
