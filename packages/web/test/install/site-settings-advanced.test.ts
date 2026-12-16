// @vitest-environment happy-dom
/**
 * Site settings show what people change: addresses, publishing and build
 * mode. Everything set once (the preview, media folders, the settings file,
 * connections) waits in one closed Advanced fold, which a link to one of
 * its sections opens. Connections list only what this site has of its own,
 * with one way to add a key or author.
 */
import { afterEach, describe, expect, it } from "vitest";
import { byText, click, field, renderApp, startServer, submit, type, until, type MockServer, type Rendered } from "./harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
});

function siteOf(server: MockServer): string {
  const id = [...server.backend.sites.values()][0]?.id;
  if (!id) throw new Error("The mock has no site");
  return id;
}

const advanced = () => document.querySelector<HTMLDetailsElement>("details.app-settings__advanced");
const headings = () => [...document.querySelectorAll("h2")].map((heading) => heading.textContent?.trim());
const connections = () => document.getElementById("connections");

describe("site settings", () => {
  it("show addresses, publishing and build mode, with the rest folded away and no field keys", async () => {
    const server = await startServer({ mode: "local", setup: "done" });
    page = await renderApp(server, `/sites/${siteOf(server)}/settings`);
    await until(() => expect(field(document, "Live site")).not.toBeNull());

    expect(headings()).toEqual(expect.arrayContaining(["Addresses", "Publishing", "Assistant"]));
    expect(headings()).not.toContain("Online");
    expect(advanced()?.open).toBe(false);
    expect(advanced()?.querySelector("summary")?.textContent).toBe("Advanced");
    expect(page.text()).not.toContain("urls.production");
    expect(page.text()).toContain("Everything is saved.");
  });

  it("say saved settings wait in Proof once a save is waiting there", async () => {
    const server = await startServer({ mode: "local", setup: "done" });
    page = await renderApp(server, `/sites/${siteOf(server)}/settings`);
    await until(() => expect(field(document, "Live site")).not.toBeNull());
    expect(page.text()).not.toContain("Saved settings wait in Proof.");

    await type(field(document, "Live site"), "https://www.example.com");
    await submit(field(document, "Live site"));
    await until(() => expect(page?.text()).toContain("Saved settings wait in Proof."));
    expect(document.querySelector(".app-config-file__head")?.textContent).toContain("In Proof");
  });

  it.each(["connections", "preview"])("open the fold when a link points into it (#%s)", async (section) => {
    const server = await startServer({ mode: "local", setup: "done" });
    page = await renderApp(server, `/sites/${siteOf(server)}/settings#${section}`);
    await until(() => expect(document.getElementById(section)).not.toBeNull());
    expect(advanced()?.open).toBe(true);
    expect(advanced()?.contains(document.getElementById(section))).toBe(true);
  });
});

describe("one publishing author, where people sign in", () => {
  const button = (text: string) => byText(connections()!, "button", text);

  it("is off at first, is turned on by saving a name and e-mail, and goes back to each person's own", async () => {
    const server = await startServer({ mode: "hosted", setup: "done", role: "owner" });
    page = await renderApp(server, `/sites/${siteOf(server)}/settings#connections`);
    await until(() => expect(connections()?.textContent).toContain("Now: each person’s own name and email"));
    expect(advanced()?.open).toBe(true);
    expect(button("Use each person’s own name")).toBeNull();

    await click(button("Use one author for every version…"));
    await type(field(connections()!, "Name"), "Site team");
    await type(field(connections()!, "Email"), "team@example.com");
    await submit(field(connections()!, "Email"));
    await until(() => expect(connections()?.textContent).toContain("Every version is recorded as Site team <team@example.com>."));
    expect(server.log.filter((entry) => entry.method === "PUT" && entry.path.endsWith("/author")).map((entry) => entry.body)).toEqual([{ author: { name: "Site team", email: "team@example.com", forAccounts: true } }]);

    await click(button("Use each person’s own name"));
    await until(() => expect(connections()?.textContent).toContain("Now: each person’s own name and email"));
  });

  it("isn't offered on a person's own computer", async () => {
    const server = await startServer({ mode: "local", setup: "done" });
    page = await renderApp(server, `/sites/${siteOf(server)}/settings#connections`);
    await until(() => expect(connections()?.textContent).toContain("This site uses the shared keys and author."));
    expect(connections()?.textContent).not.toContain("every version");
  });
});

describe("connections", () => {
  it("list only what this site has of its own, and add one through a single picker", async () => {
    const server = await startServer({ mode: "local", setup: "done" });
    page = await renderApp(server, `/sites/${siteOf(server)}/settings`);
    await until(() => expect(connections()?.textContent).toContain("This site uses the shared keys and author."));
    expect(connections()?.querySelectorAll(".sites-conns li")).toHaveLength(0);

    await click(byText(connections()!, "button", "Use a different key for this site…"));
    const picker = connections()!.querySelector<HTMLSelectElement>("select")!;
    const choices = [...picker.options].map((option) => option.textContent);
    expect(choices).toContain("Images (OpenAI)");
    expect(choices).toContain("Publishing author");
    expect(choices).not.toContain("fly");

    const { act } = await import("react");
    await act(async () => {
      picker.value = "openai";
      picker.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const key = field(connections()!, "This site’s own images (openai) key");
    await type(key, "sk-test-0000-1234");
    await submit(key);

    await until(() => expect(connections()?.querySelector(".sites-conns")?.textContent).toContain("Images (OpenAI)"));
    expect(connections()?.textContent).toContain("This site’s own key, ending");
    expect(connections()?.textContent).not.toContain("This site uses the shared keys and author.");
  });
});
