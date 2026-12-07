// @vitest-environment happy-dom
/**
 * The form builder's own settings: Appearance and Spam protection start
 * folded, Spam protection says whether it is on, and the site's Turnstile
 * secret is kept beside the form's site key.
 */
import { afterEach, describe, expect, it } from "vitest";
import { field, renderApp, startServer, type, until, type MockServer, type Rendered } from "./harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
});

const CONTACT = "src/content/forms/contact.json";

async function open(spam?: Record<string, unknown>): Promise<{ server: MockServer; siteId: string }> {
  const server = await startServer({ mode: "local" });
  const siteId = [...server.backend.sites.keys()][0]!;
  if (spam) {
    const site = (server.backend as unknown as { site(id: string): { read(path: string): Buffer | null; write(path: string, bytes: Buffer): void } }).site(siteId);
    const form = JSON.parse(String(site.read(CONTACT))) as Record<string, unknown>;
    site.write(CONTACT, Buffer.from(`${JSON.stringify({ ...form, spam }, null, 2)}\n`));
  }
  page = await renderApp(server, `/sites/${siteId}/forms/contact`);
  await until(() => expect(fold("Spam protection")).not.toBeNull());
  return { server, siteId };
}

const fold = (title: string) => [...document.querySelectorAll<HTMLDetailsElement>('[aria-label="Form settings"] details')].find((details) => details.querySelector("summary")?.textContent?.startsWith(title)) ?? null;
const state = () => fold("Spam protection")?.querySelector("summary .g-tag")?.textContent;
const secret = () => field(document, "Cloudflare Turnstile secret key");

describe("form settings", () => {
  it("start with Appearance and Spam protection folded, spam protection on by default", async () => {
    await open();
    expect(fold("Appearance")?.open).toBe(false);
    expect(fold("Spam protection")?.open).toBe(false);
    expect(state()).toBe("On");
    expect(secret()).toBeNull();
  });

  it("say spam protection is off when every check is off", async () => {
    await open({ honeypot: false, minSeconds: 0 });
    expect(state()).toBe("Off");
  });

  it("keep the site's Turnstile secret beside a form's site key", async () => {
    const { server, siteId } = await open({ turnstileSiteKey: "0x4AAAAAAAsite" });
    await until(() => expect(secret()).not.toBeNull());
    expect(document.body.textContent).toContain("One secret serves every form on this site that shows it.");

    await type(secret(), "0x4AAAAAAAsecret9876");
    const { act } = await import("react");
    await act(async () => {
      secret()!.focus();
      secret()!.blur();
    });
    await until(() => expect(document.body.textContent).toContain("Set, ending in 9876."));
    const saves = server.log.filter((entry) => entry.method === "PATCH" && entry.path === `/api/sites/${siteId}/capture`);
    expect(saves.map((entry) => entry.body)).toEqual([{ turnstileSecret: "0x4AAAAAAAsecret9876" }]);
    expect(secret()?.value).toBe("");
  });
});
