// @vitest-environment happy-dom
/**
 * Custom roles in People, as an owner: making one (its access chosen once,
 * the screens its base may open, the server's refusals in the dialog),
 * editing its name and screens (its access shown, never offered), deleting
 * it; giving one from a person's role choice and the invite form; someone
 * who signs in through the provider offered only those built on their role.
 * Someone holding one reads it as “Writers (Contributor)” in People, the
 * account menu and on Your account. Nobody else sees the section.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { byText, click, field, refusals, renderApp, startServer, type, until, type MockServer, type Rendered } from "./harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

interface Roles {
  roles: Array<{ id: string; name: string; base: "editor" | "contributor"; screens: string[] }>;
  accounts: Array<{ id: string; name: string; role: string; customRoleId?: string }>;
}

/** A role made the way an owner makes one, held by `holder` if one is named: the mock's own state, as the server keeps it. */
function holding(server: MockServer, holder: string | null, role: Roles["roles"][number]): void {
  const state = server.accounts as unknown as Roles;
  state.roles.push(role);
  const person = state.accounts.find((account) => account.name === holder);
  if (!person) return;
  person.role = role.base;
  person.customRoleId = role.id;
}

function calls(server: MockServer, method: string, path: RegExp) {
  return server.log.filter((entry) => entry.method === method && path.test(entry.path));
}

function openDialog(): HTMLDialogElement {
  const found = [...document.querySelectorAll("dialog")].find((element) => element.open);
  if (!found) throw new Error("No dialog is open");
  return found;
}

function row(name: string): HTMLTableRowElement {
  const found = [...document.querySelectorAll<HTMLTableRowElement>(".accounts-table tbody tr")].find((candidate) => candidate.textContent?.includes(name));
  if (!found) throw new Error(`No row for ${name}`);
  return found;
}

function roleItem(name: string): HTMLLIElement | null {
  return [...document.querySelectorAll<HTMLLIElement>(".accounts-invitation")].find((item) => item.querySelector(".accounts-person__name")?.textContent === name) ?? null;
}

/** The screens the role dialog offers, by their checkbox labels, and which are ticked. */
function checklist(): Record<string, boolean> {
  return Object.fromEntries([...openDialog().querySelectorAll<HTMLLabelElement>("label.app-check")].map((label) => [label.textContent?.trim() ?? "", (label.querySelector("input") as HTMLInputElement).checked]));
}

async function tick(screen: string): Promise<void> {
  const label = [...openDialog().querySelectorAll("label.app-check")].find((candidate) => candidate.textContent?.trim() === screen);
  await click(label?.querySelector("input") ?? null);
}

async function choose(select: HTMLSelectElement, value: string): Promise<void> {
  const { act } = await import("react");
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

function optionLabels(select: HTMLSelectElement): string[] {
  return [...select.options].map((option) => option.textContent ?? "");
}

async function open(options: { provider?: { name: string; people?: string[] } } = {}, before?: (server: MockServer) => void): Promise<MockServer> {
  const server = await startServer({ mode: "hosted", setup: "done", role: "owner", ...options });
  before?.(server);
  page = await renderApp(server, "/install");
  await until(() => expect(document.querySelector(".accounts-table tbody tr")).not.toBeNull());
  return server;
}

describe("Custom roles in People", () => {
  it("an owner makes a role: its access, the screens that access may open, and the server's refusals in the dialog", async () => {
    const server = await open();
    expect(page?.text()).toContain("Custom roles");
    await click(byText(document, "button", "New role"));
    await until(() => expect(openDialog().textContent).toContain("New role"));
    expect(openDialog().textContent).toContain("A role changes which screens its people see, not what they may do.");
    expect(openDialog().textContent).toContain("Site home, Proof, and the site’s collections are always shown.");

    // An Editor's screens, all ticked to start with; the inbox comes with Forms, and what only an owner may open isn't offered.
    expect(checklist()).toEqual({ "Version history": true, Media: true, Forms: true, "Search & AI": true, Languages: true, Online: true, Brand: true, Redirects: true, Scripts: true });
    await click(openDialog().querySelector('input[name="role-base"][value="contributor"]'));
    expect(Object.keys(checklist())).not.toContain("Online");
    for (const screen of ["Version history", "Forms", "Search & AI", "Languages", "Redirects", "Scripts"]) await tick(screen);

    await type(field(openDialog(), "Name"), "  Writers ");
    await click(byText(openDialog(), "button", "Make role"));
    await until(() => expect(calls(server, "POST", /^\/api\/people\/roles$/)).toHaveLength(1));
    expect(calls(server, "POST", /^\/api\/people\/roles$/)[0]?.body).toEqual({ name: "  Writers ", base: "contributor", screens: ["media", "brand"] });
    await until(() => expect(roleItem("Writers")?.textContent).toContain("Contributor access · Shows Media and Brand"));

    await click(byText(document, "button", "New role"));
    await until(() => expect(openDialog().textContent).toContain("New role"));
    await type(field(openDialog(), "Name"), "WRITERS");
    await click(byText(openDialog(), "button", "Make role"));
    await until(() => expect(openDialog().textContent).toContain("There's a role called “WRITERS” already. Choose another name."));
    expect(server.accounts && (server.accounts as unknown as Roles).roles).toHaveLength(1);
    expect(refusals(server)).toEqual([]);
  });

  it("edits a role's name and screens, its access shown and never offered, then deletes it: its people keep the base role", async () => {
    const server = await open({}, (mock) => holding(mock, "Jo Chen", { id: "writers", name: "Writers", base: "contributor", screens: ["media"] }));
    await click(byText(roleItem("Writers")!, "button", "Edit…"));
    await until(() => expect(openDialog().textContent).toContain("Edit “Writers”"));
    expect(openDialog().querySelector('input[name="role-base"]')).toBeNull();
    expect(openDialog().textContent).toContain("Contributor access");
    expect(openDialog().textContent).toContain("To change what someone may do, give them another role.");
    expect(checklist()).toMatchObject({ Media: true, Brand: false });
    await tick("Brand");
    await type(field(openDialog(), "Name"), "Blog writers");
    await click(byText(openDialog(), "button", "Save role"));
    await until(() => expect(calls(server, "PATCH", /^\/api\/people\/roles\//).at(-1)?.body).toEqual({ name: "Blog writers", screens: ["media", "brand"] }));
    await until(() => expect(roleItem("Blog writers")?.textContent).toContain("Shows Media and Brand"));
    await until(() => expect(row("Jo Chen").querySelector("select")?.selectedOptions[0]?.textContent).toBe("Blog writers (Contributor)"));

    await click(byText(roleItem("Blog writers")!, "button", "Delete…"));
    await until(() => expect(openDialog().textContent).toContain("Delete “Blog writers”?"));
    expect(openDialog().textContent).toContain("Everyone who has it stays a Contributor and sees every screen a Contributor may use.");
    await click(byText(openDialog(), "button", "Delete role"));
    await until(() => expect(roleItem("Blog writers")).toBeNull());
    expect(calls(server, "DELETE", /^\/api\/people\/roles\//)).toHaveLength(1);
    await until(() => expect((row("Jo Chen").querySelector("select") as HTMLSelectElement).value).toBe("contributor"));
  });

  it("gives a custom role from someone's role choice and from the invite form, which send it by id", async () => {
    const server = await open({}, (mock) => holding(mock, null, { id: "writers", name: "Writers", base: "contributor", screens: ["media"] }));
    const select = row("Robin Park").querySelector("select") as HTMLSelectElement;
    expect(optionLabels(select)).toEqual(["Owner", "Editor", "Contributor", "Writers (Contributor)"]);
    await choose(select, "custom:writers");
    await until(() => expect(calls(server, "PATCH", /^\/api\/people\/(?!roles)/).at(-1)?.body).toEqual({ customRoleId: "writers" }));
    await until(() => expect((server.accounts as unknown as Roles).accounts.find((person) => person.name === "Robin Park")).toMatchObject({ role: "contributor", customRoleId: "writers" }));
    await until(() => expect((row("Robin Park").querySelector("select") as HTMLSelectElement).value).toBe("custom:writers"));

    const writers = openInviteChoice("Writers (Contributor)");
    expect(writers.textContent).toContain("Shows Media");
    await click(writers.querySelector("input"));
    await type(field(document, "E-mail of the person to invite"), "ana@example.com");
    await click(byText(document, "button", "Invite"));
    await until(() => expect(calls(server, "POST", /^\/api\/people\/invitations$/)[0]?.body).toEqual({ email: "ana@example.com", customRoleId: "writers" }));
    await click(byText(openDialog(), "button", "Done"));
    await until(() => expect([...document.querySelectorAll(".accounts-invitation")].find((item) => item.textContent?.includes("ana@example.com"))?.textContent).toContain("Writers (Contributor) · invited by"));
    expect(refusals(server)).toEqual([]);
  });

  it("someone who signs in through the provider is offered only the custom roles built on the role it gave them", async () => {
    const server = await open({ provider: { name: "Acme ID", people: ["robin@example.com", "jo@example.com"] } }, (mock) => {
      holding(mock, null, { id: "writers", name: "Writers", base: "contributor", screens: ["media"] });
      holding(mock, null, { id: "reviewers", name: "Reviewers", base: "editor", screens: ["history"] });
    });
    const select = () => row("Robin Park").querySelector("select") as HTMLSelectElement;
    expect(optionLabels(select())).toEqual(["Editor", "Reviewers (Editor)"]);
    expect(row("Robin Park").textContent).toContain("Access set at Acme ID");
    await choose(select(), "custom:reviewers");
    await until(() => expect(calls(server, "PATCH", /^\/api\/people\//).at(-1)?.body).toEqual({ customRoleId: "reviewers" }));
    await until(() => expect(select().value).toBe("custom:reviewers"));
    await choose(select(), "editor");
    await until(() => expect(calls(server, "PATCH", /^\/api\/people\//).at(-1)?.body).toEqual({ customRoleId: null }));
    await until(() => expect(select().value).toBe("editor"));
    expect(optionLabels(row("Jo Chen").querySelector("select") as HTMLSelectElement)).toEqual(["Contributor", "Writers (Contributor)"]);
  });

  it.each<"editor" | "contributor">(["editor", "contributor"])("isn't there for the %s", async (role) => {
    const server = await startServer({ mode: "hosted", setup: "done", role });
    page = await renderApp(server, "/install");
    await until(() => expect(page?.text()).toContain("This isn’t part of your account."));
    expect(page?.text()).not.toContain("Custom roles");
    expect(server.log.some((entry) => entry.path.startsWith("/api/people"))).toBe(false);
  });
});

function openInviteChoice(label: string): HTMLLabelElement {
  const found = [...document.querySelectorAll<HTMLLabelElement>(".accounts-invite label.app-model")].find((candidate) => candidate.querySelector(".app-model__name")?.textContent === label);
  if (!found) throw new Error(`No invite choice ${label}`);
  return found;
}

describe("Someone holding a custom role", () => {
  it("reads it with its base, in the account menu and on Your account", async () => {
    const server = await startServer({ mode: "hosted", setup: "done", role: "contributor" });
    holding(server, "Jo Chen", { id: "writers", name: "Writers", base: "contributor", screens: ["media"] });
    page = await renderApp(server, "/account");
    await until(() => expect(document.querySelector("#role")?.textContent).toContain("Writers (Contributor)"));
    expect(document.querySelector("#role")?.textContent).toContain("Edits the site and sees changes in Proof. An editor or owner publishes them.");
    await click(document.querySelector(".accounts-menu"));
    await until(() => expect(document.querySelector('[role="menu"]')?.textContent).toContain("Jo Chen · Writers (Contributor)"));
  });
});
