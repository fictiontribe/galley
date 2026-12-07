// @vitest-environment happy-dom
/**
 * Custom roles where people see them: someone holding one reads it as
 * “Writers (Contributor)” in the account menu and on Your account.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { click, renderApp, startServer, until, type MockServer, type Rendered } from "./harness";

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

/** A role made the way an owner makes one, held by `holder`: the mock's own state, as the server keeps it. */
function holding(server: MockServer, holder: string, role: Roles["roles"][number]): void {
  const state = server.accounts as unknown as Roles;
  state.roles.push(role);
  const person = state.accounts.find((account) => account.name === holder)!;
  person.role = role.base;
  person.customRoleId = role.id;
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
