/**
 * Custom roles and a person's own sidebar over real HTTP, against the real
 * engine: owners make, change and delete roles; the bodies are strict; only
 * an owner reaches the role routes; a custom role's people may do exactly
 * what its base may, whatever screens it shows, from the very next request
 * and without signing in again; and a person's sidebar is theirs alone.
 */
import { afterAll, describe, expect, it } from "vitest";
import { englishOf } from "@galley/core/messages";
import { collectionRowKey, CUSTOM_ROLE_GONE, readSidebarPreference, type AccountSession, type CustomRole, type People, type SidebarPreference } from "@galley/core/install";
import type { MetaInfo } from "@galley/core/types";
import { ROLE_REFUSAL } from "../src/app";
import { call, EDITOR, sandbox, startHosted, type Started } from "./hosted-helpers";

const box = sandbox("accounts-roles");
const PASSWORD = "correct horse battery staple";

afterAll(() => box.cleanup(), 120_000);

async function signIn(port: number, email: string): Promise<string> {
  const answer = await call(port, "POST", "/api/auth/login", { body: { email, password: PASSWORD } });

  if (answer.status !== 200) throw new Error(`sign-in failed: ${answer.status} ${answer.text}`);
  return answer.cookies[0]!;
}

/** An install whose owner is Sam, signed in; `join` invites someone with a role or a custom role and has them accept. */
async function withOwner(): Promise<Started & { owner: string; join: (email: string, given: { role: string } | { customRoleId: string }, name: string) => Promise<{ id: string; cookie: string }> }> {
  const started = await startHosted(box, box.folder("home"), { GALLEY_PUBLIC_URL: EDITOR, GALLEY_PASSWORD: PASSWORD, GALLEY_OWNER_NAME: "Sam Owner", GALLEY_OWNER_EMAIL: "sam@example.com" });
  const owner = await signIn(started.port, "sam@example.com");
  const join = async (email: string, given: { role: string } | { customRoleId: string }, name: string) => {
    const invited = await call(started.port, "POST", "/api/people/invitations", { cookie: owner, body: { email, ...given } });

    expect(invited.status, invited.text).toBe(200);
    const accepted = await call(started.port, "POST", "/api/auth/link", { body: { code: String(invited.body.link.url).split("#")[1], password: PASSWORD, name } });

    expect(accepted.status, accepted.text).toBe(200);
    const cookie = accepted.cookies[0]!;

    return { id: (await call<AccountSession>(started.port, "GET", "/api/account", { cookie })).body.id, cookie };
  };

  return { ...started, owner, join };
}

async function makeRole(port: number, owner: string, body: { name: string; base: string; screens: string[] }): Promise<CustomRole> {
  const made = await call<CustomRole>(port, "POST", "/api/people/roles", { cookie: owner, body });

  expect(made.status, made.text).toBe(200);
  return made.body;
}

const meta = async (port: number, cookie: string) => (await call<MetaInfo>(port, "GET", "/api/meta", { cookie })).body.account!;
const publish = (port: number, cookie: string) => call(port, "POST", "/api/sites/not-a-site/publish", { cookie, body: {} });

describe("an owner's custom roles", () => {
  it("are made, changed and deleted by an owner, listed with People, and logged", async () => {
    const { port, owner, logs } = await withOwner();
    const made = await makeRole(port, owner, { name: "Marketing", base: "editor", screens: ["media", "forms", "media"] });

    expect(made).toEqual({ id: expect.any(String), name: "Marketing", base: "editor", screens: ["media", "forms"] });
    expect((await call<People>(port, "GET", "/api/people", { cookie: owner })).body.roles).toEqual([made]);
    const changed = await call<CustomRole>(port, "PATCH", `/api/people/roles/${made.id}`, { cookie: owner, body: { name: "Marketing team", screens: ["media"] } });

    expect(changed.status, changed.text).toBe(200);
    expect(changed.body).toEqual({ ...made, name: "Marketing team", screens: ["media"] });
    expect(await call(port, "POST", "/api/people/roles", { cookie: owner, body: { name: "MARKETING TEAM", base: "contributor", screens: [] } })).toMatchObject({ status: 409 });
    expect(await call(port, "POST", "/api/people/roles", { cookie: owner, body: { name: "contributor", base: "contributor", screens: [] } })).toMatchObject({ status: 409 });
    expect(await call(port, "DELETE", `/api/people/roles/${made.id}`, { cookie: owner })).toMatchObject({ status: 200, body: { ok: true } });
    expect((await call<People>(port, "GET", "/api/people", { cookie: owner })).body.roles).toEqual([]);
    expect(await call(port, "DELETE", `/api/people/roles/${made.id}`, { cookie: owner })).toMatchObject({ status: 404, body: { error: { message: englishOf(CUSTOM_ROLE_GONE) } } });
    expect(logs.join("\n")).toContain("Sam Owner (Owner) made the custom role Marketing, with Editor access.");
    expect(logs.join("\n")).toContain("Sam Owner (Owner) changed the custom role Marketing, now called Marketing team.");
    expect(logs.join("\n")).toContain("Sam Owner (Owner) deleted the custom role Marketing team; the 0 people who had it keep Editor access.");
  });

  it("take strict bodies (400) and a role id that can be one (404)", async () => {
    const { port, owner, join } = await withOwner();
    const ed = await join("ed@example.com", { role: "editor" }, "Ed Editor");
    const role = await makeRole(port, owner, { name: "Writers", base: "contributor", screens: [] });
    const refused: Array<[string, string, unknown]> = [
      ["POST", "/api/people/roles", { name: "X", base: "editor", screens: [], extra: true }],
      ["POST", "/api/people/roles", { name: "X", base: "owner", screens: [] }],
      ["POST", "/api/people/roles", { name: "X", base: "editor", screens: ["Media"] }],
      ["POST", "/api/people/roles", { name: "X", base: "editor" }],
      ["PATCH", `/api/people/roles/${role.id}`, { base: "editor" }],
      ["PATCH", `/api/people/roles/${role.id}`, {}],
      ["PATCH", `/api/people/${ed.id}`, { role: "contributor", customRoleId: role.id }],
      ["PATCH", `/api/people/${ed.id}`, { customRoleId: "not an id!" }],
      ["POST", "/api/people/invitations", { email: "cy@example.com" }],
      ["POST", "/api/people/invitations", { email: "cy@example.com", role: "contributor", customRoleId: role.id }],
    ];

    for (const [method, path, body] of refused) expect((await call(port, method, path, { cookie: owner, body })).status, `${method} ${path} ${JSON.stringify(body)}`).toBe(400);
    expect((await call(port, "POST", "/api/people/roles", { cookie: owner, body: { name: "X", base: "editor", screens: [], extra: true } })).body.error.message).toBe("“extra” isn't expected here.");
    expect((await call<People>(port, "GET", "/api/people", { cookie: owner })).body.roles).toEqual([role]);
    for (const [method, path] of [
      ["PATCH", `/api/people/roles/${"x".repeat(65)}`],
      ["DELETE", `/api/people/roles/${"x".repeat(65)}`],
      ["PATCH", "/api/people/roles/no-such-role"],
    ] as const) {
      expect(await call(port, method, path, { cookie: owner, body: { name: "Y" } }), `${method} ${path}`).toMatchObject({ status: 404, body: { error: { message: englishOf(CUSTOM_ROLE_GONE) } } });
    }
    expect(await call(port, "PATCH", `/api/people/${ed.id}`, { cookie: owner, body: { customRoleId: "no-such-role" } })).toMatchObject({ status: 404, body: { error: { message: englishOf(CUSTOM_ROLE_GONE) } } });
    // A role and null: that role, and no custom role.
    expect(await call(port, "PATCH", `/api/people/${ed.id}`, { cookie: owner, body: { role: "editor", customRoleId: null } })).toMatchObject({ status: 200, body: { role: "editor" } });
  });

  it("are an owner's alone: an editor and a contributor are refused all three routes", async () => {
    const { port, owner, join } = await withOwner();
    const role = await makeRole(port, owner, { name: "Writers", base: "contributor", screens: [] });
    const ed = await join("ed@example.com", { role: "editor" }, "Ed Editor");
    const cy = await join("cy@example.com", { customRoleId: role.id }, "Cy Contributor");

    for (const cookie of [ed.cookie, cy.cookie]) {
      for (const [method, path, body] of [
        ["POST", "/api/people/roles", { name: "Mine", base: "editor", screens: [] }],
        ["PATCH", `/api/people/roles/${role.id}`, { screens: ["brand"] }],
        ["DELETE", `/api/people/roles/${role.id}`, undefined],
      ] as const) {
        expect(await call(port, method, path, { cookie, ...(body ? { body } : {}) }), `${method} ${path}`).toMatchObject({ status: 403, body: { error: { code: "forbidden", message: englishOf(ROLE_REFUSAL) } } });
      }
    }
    expect((await call<People>(port, "GET", "/api/people", { cookie: owner })).body.roles).toEqual([role]);
  });
});

describe("someone with a custom role", () => {
  it("given one with a lower base: the same browser's next publish is refused, it stays signed in, and meta shows the custom role", async () => {
    const { port, owner, join, logs } = await withOwner();
    const ed = await join("ed@example.com", { role: "editor" }, "Ed Editor");
    const role = await makeRole(port, owner, { name: "Writers", base: "contributor", screens: ["media", "forms"] });

    expect((await publish(port, ed.cookie)).status).toBe(404);
    const given = await call(port, "PATCH", `/api/people/${ed.id}`, { cookie: owner, body: { customRoleId: role.id } });

    expect(given.status, given.text).toBe(200);
    expect(given.body).toMatchObject({ role: "contributor", customRoleId: role.id });
    expect(await publish(port, ed.cookie)).toMatchObject({ status: 403, body: { error: { code: "forbidden", message: englishOf(ROLE_REFUSAL) } } });
    expect((await call(port, "GET", "/api/account", { cookie: ed.cookie })).status).toBe(200);
    expect(await meta(port, ed.cookie)).toMatchObject({ role: "contributor", access: ["edit"], customRoleId: role.id, customRole: role });
    expect((await call<People>(port, "GET", "/api/people", { cookie: owner })).body.accounts.find((one) => one.id === ed.id)).toMatchObject({ role: "contributor", customRoleId: role.id });
    expect(logs.join("\n")).toContain("Sam Owner (Owner) changed the role of Ed Editor (Editor) to Contributor.");
    expect(logs.join("\n")).toContain("Sam Owner (Owner) gave Ed Editor (Contributor) the custom role Writers.");
    expect((await call(port, "PATCH", `/api/people/${ed.id}`, { cookie: owner, body: { customRoleId: null } })).body).toMatchObject({ role: "contributor" });
    expect(logs.join("\n")).toContain("Sam Owner (Owner) took the custom role Writers off Ed Editor (Contributor).");
  });

  it("can't call what its base can't, whatever screens it shows: a Contributor-based role with the inbox reads no inbox and publishes nothing", async () => {
    const { port, owner, join } = await withOwner();
    const role = await makeRole(port, owner, { name: "Inbox readers", base: "contributor", screens: ["inbox", "forms", "online", "settings"] });
    const cy = await join("cy@example.com", { customRoleId: role.id }, "Cy Contributor");

    expect(await meta(port, cy.cookie)).toMatchObject({ role: "contributor", access: ["edit"], customRole: role });
    for (const answer of [
      await call(port, "GET", "/api/sites/not-a-site/inbox", { cookie: cy.cookie }),
      await publish(port, cy.cookie),
      await call(port, "PUT", "/api/sites/not-a-site/config", { cookie: cy.cookie, body: {} }),
      await call(port, "GET", "/api/people", { cookie: cy.cookie }),
    ]) {
      expect(answer).toMatchObject({ status: 403, body: { error: { message: englishOf(ROLE_REFUSAL) } } });
    }
  });

  it("keeps their browser and their base's rights when the role is deleted; a change of its screens shows at the next meta", async () => {
    const { port, owner, join } = await withOwner();
    const role = await makeRole(port, owner, { name: "Writers", base: "editor", screens: ["media"] });
    const ed = await join("ed@example.com", { customRoleId: role.id }, "Ed Editor");

    expect((await meta(port, ed.cookie)).customRole?.screens).toEqual(["media"]);
    expect((await call(port, "PATCH", `/api/people/roles/${role.id}`, { cookie: owner, body: { screens: ["brand", "forms"] } })).status).toBe(200);
    expect((await meta(port, ed.cookie)).customRole).toEqual({ ...role, screens: ["brand", "forms"] });
    expect((await publish(port, ed.cookie)).status).toBe(404);
    expect((await call(port, "DELETE", `/api/people/roles/${role.id}`, { cookie: owner })).status).toBe(200);
    expect((await call(port, "GET", "/api/account", { cookie: ed.cookie })).status).toBe(200);
    const after = await meta(port, ed.cookie);

    expect(after).toMatchObject({ role: "editor", access: ["edit", "publish"] });
    expect(after.customRole).toBeUndefined();
    expect(after.customRoleId).toBeUndefined();
    expect((await publish(port, ed.cookie)).status).toBe(404);
  });
});

describe("a person's own sidebar", () => {
  it("is kept with PATCH /api/account, comes back in meta, is strict at every level, cleared by null, and never in People", async () => {
    const { port, owner, join } = await withOwner();
    const ed = await join("ed@example.com", { role: "editor" }, "Ed Editor");
    const sidebar: SidebarPreference = { showing: { kind: "saved", name: "Mine" }, custom: { order: ["brand", collectionRowKey("case studies")], hidden: ["scripts"] }, saved: [{ name: "Mine", order: ["media"], hidden: [] }] };
    const saved = await call<AccountSession>(port, "PATCH", "/api/account", { cookie: ed.cookie, body: { sidebar } });
    const keys = Array.from({ length: 100 }, (_, at) => collectionRowKey(`collection ${at}`));
    const oversized: SidebarPreference = { ...sidebar, saved: Array.from({ length: 10 }, (_, at) => ({ name: `View ${at}`, order: keys, hidden: keys })) };

    expect(saved.status, saved.text).toBe(200);
    expect(saved.body.sidebar).toEqual(sidebar);
    expect((await meta(port, ed.cookie)).sidebar).toEqual(sidebar);
    expect((await meta(port, owner)).sidebar).toBeNull();
    for (const wrong of [
      { ...sidebar, custom: { ...sidebar.custom, extra: [] } },
      { ...sidebar, showing: { kind: "saved", name: "Mine", id: "mine" } },
      { ...sidebar, showing: { kind: "advanced" } },
      { ...sidebar, saved: [{ ...sidebar.saved[0], pinned: true }] },
      { ...sidebar, custom: { order: ["NOT A KEY"], hidden: [] } },
      { ...sidebar, extra: 1 },
      { ...sidebar, saved: [{ name: "A\u202EB", order: [], hidden: [] }] },
      { ...sidebar, saved: [{ name: "Nul\u0000", order: [], hidden: [] }] },
      { ...sidebar, custom: { order: ["c:case studies"], hidden: [] } },
      oversized,
    ]) {
      expect((await call(port, "PATCH", "/api/account", { cookie: ed.cookie, body: { sidebar: wrong } })).status, JSON.stringify(wrong)).toBe(400);
    }
    expect((await meta(port, ed.cookie)).sidebar).toEqual(sidebar);
    const fitted = readSidebarPreference(oversized);
    expect((await call<AccountSession>(port, "PATCH", "/api/account", { cookie: ed.cookie, body: { sidebar: fitted } })).body.sidebar).toEqual(fitted);
    expect((await call<AccountSession>(port, "PATCH", "/api/account", { cookie: ed.cookie, body: { sidebar } })).body.sidebar).toEqual(sidebar);
    expect((await call(port, "GET", "/api/people", { cookie: owner })).text).not.toContain("sidebar");
    expect((await call<AccountSession>(port, "PATCH", "/api/account", { cookie: ed.cookie, body: { sidebar: null } })).body.sidebar).toBeNull();
    expect((await meta(port, ed.cookie)).sidebar).toBeNull();
  });
});
