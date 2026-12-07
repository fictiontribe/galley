/**
 * HTTP integration tests for custom roles (/api/roles*) and per-user sidebar
 * customization (/api/account/sidebar) on a real hosted server.
 */
import { afterAll, describe, expect, it } from "vitest";
import { policyForPreset, SIDEBAR_PRESET_IDS, type AccountSession, type CustomRole, type SidebarPreset, type UserSidebarPreference } from "@galley/core/install";
import type { MetaInfo } from "@galley/core/types";
import { call, EDITOR, sandbox, startHosted, type Started } from "./hosted-helpers";

const box = sandbox("roles");
const PASSWORD = "correct horse battery staple";
const OPERATOR = "an-operator-token-for-scripts-0000";

afterAll(() => box.cleanup(), 120_000);

async function signIn(port: number, email: string, password = PASSWORD): Promise<string> {
  const answer = await call(port, "POST", "/api/auth/login", { body: { email, password } });
  if (answer.status !== 200) throw new Error(`sign-in failed: ${answer.status} ${answer.text}`);
  return answer.cookies[0]!;
}

async function withOwner(): Promise<Started & { owner: string }> {
  const started = await startHosted(box, box.folder("home"), {
    GALLEY_PUBLIC_URL: EDITOR,
    GALLEY_PASSWORD: PASSWORD,
    GALLEY_OWNER_NAME: "Sam Owner",
    GALLEY_OWNER_EMAIL: "sam@example.com",
    GALLEY_TOKEN: OPERATOR,
  });
  return { ...started, owner: await signIn(started.port, "sam@example.com") };
}

function codeIn(url: string): string {
  return url.split("#")[1]!;
}

async function inviteAndJoin(
  port: number,
  ownerCookie: string,
  input: { email: string; role: "owner" | "editor" | "contributor"; name: string; customRoleId?: string },
): Promise<{ id: string; cookie: string }> {
  const invited = await call(port, "POST", "/api/people/invitations", {
    cookie: ownerCookie,
    body: { email: input.email, role: input.role, ...(input.customRoleId ? { customRoleId: input.customRoleId } : {}) },
  });
  expect(invited.status, invited.text).toBe(200);
  const accepted = await call(port, "POST", "/api/auth/link", {
    body: { code: codeIn(invited.body.link.url), password: PASSWORD, name: input.name },
  });
  expect(accepted.status, accepted.text).toBe(200);
  const cookie = accepted.cookies[0]!;
  const me = await call<AccountSession>(port, "GET", "/api/account", { cookie });
  return { id: me.body.id, cookie };
}

describe("custom roles and sidebar preference HTTP API", () => {
  it("enforces owner-only CRUD on /api/roles, resolves policy in GET /api/meta, and persists PATCH /api/account/sidebar", async () => {
    const { port, owner } = await withOwner();
    const editor = await inviteAndJoin(port, owner, { email: "ed@example.com", role: "editor", name: "Ed Editor" });
    const contributor = await inviteAndJoin(port, owner, { email: "con@example.com", role: "contributor", name: "Con Writer" });

    // Any signed-in user may GET /api/roles.
    for (const cookie of [owner, editor.cookie, contributor.cookie]) {
      const list = await call<{ roles: CustomRole[]; presets: SidebarPreset[] }>(port, "GET", "/api/roles", { cookie });
      expect(list.status).toBe(200);
      expect(list.body.roles).toEqual([]);
      expect(list.body.presets.map((p) => p.id)).toEqual([...SIDEBAR_PRESET_IDS]);
    }

    // Editor and contributor are refused 403 on POST/PATCH/DELETE /api/roles.
    for (const cookie of [editor.cookie, contributor.cookie]) {
      const refused = await call(port, "POST", "/api/roles", {
        cookie,
        body: { name: "Sneaky Role", baseRole: "contributor", sidebar: policyForPreset("simple") },
      });
      expect(refused.status).toBe(403);
    }

    // Owner creates a custom role.
    const created = await call<CustomRole>(port, "POST", "/api/roles", {
      cookie: owner,
      body: {
        name: "Simple Writer",
        description: "Only essentials in the sidebar",
        baseRole: "contributor",
        sidebar: {
          preset: "simple",
          allowedItems: ["home", "proof", "content", "media"],
          defaultOrder: ["home", "content", "proof", "media"],
          allowCustomizeSidebar: true,
        },
      },
    });
    expect(created.status, created.text).toBe(200);
    expect(created.body.name).toBe("Simple Writer");
    expect(created.body.sidebar.allowedItems).toEqual(["home", "proof", "content", "media"]);

    // Editor and contributor are refused 403 on PATCH and DELETE of existing role.
    expect(
      (await call(port, "PATCH", `/api/roles/${created.body.id}`, { cookie: editor.cookie, body: { name: "Hijack" } })).status,
    ).toBe(403);
    expect((await call(port, "DELETE", `/api/roles/${created.body.id}`, { cookie: contributor.cookie })).status).toBe(403);

    // Owner invites a new user with the custom role.
    const writer = await inviteAndJoin(port, owner, {
      email: "writer@example.com",
      role: "contributor",
      name: "Wren Writer",
      customRoleId: created.body.id,
    });

    // GET /api/meta returns customRoleId, customRoleName, and resolved sidebarPolicy!
    const writerMeta = await call<MetaInfo>(port, "GET", "/api/meta", { cookie: writer.cookie });
    expect(writerMeta.status).toBe(200);
    expect(writerMeta.body.account).toMatchObject({
      name: "Wren Writer",
      role: "contributor",
      access: ["edit"],
      customRoleId: created.body.id,
      customRoleName: "Simple Writer",
      sidebarPolicy: {
        preset: "simple",
        allowedItems: ["home", "proof", "content", "media"],
        defaultOrder: ["home", "content", "proof", "media"],
        allowCustomizeSidebar: true,
      },
    });

    // Owner assigns existing editor to the custom role via PATCH /api/people/:accountId.
    const reassigned = await call(port, "PATCH", `/api/people/${editor.id}`, {
      cookie: owner,
      body: { customRoleId: created.body.id },
    });
    expect(reassigned.status, reassigned.text).toBe(200);
    expect(reassigned.body).toMatchObject({ role: "contributor", customRoleId: created.body.id, customRoleName: "Simple Writer" });

    // Owner updates the custom role's baseRole to editor -> both assigned users immediately get editor access in /api/meta.
    const updated = await call<CustomRole>(port, "PATCH", `/api/roles/${created.body.id}`, {
      cookie: owner,
      body: { baseRole: "editor", name: "Simple Editor" },
    });
    expect(updated.status, updated.text).toBe(200);
    const writerMetaAfterUpdate = await call<MetaInfo>(port, "GET", "/api/meta", { cookie: writer.cookie });
    expect(writerMetaAfterUpdate.body.account).toMatchObject({
      role: "editor",
      access: ["edit", "publish"],
      customRoleName: "Simple Editor",
    });

    // Any signed-in user saves their own sidebar preference via PATCH /api/account/sidebar.
    const prefPayload: UserSidebarPreference = {
      mode: "custom",
      order: ["content", "home", "media", "proof"],
      hidden: ["media"],
      collectionOrder: ["posts", "pages"],
      savedModes: [{ id: "writing", name: "Writing focus", order: ["content", "home"], hidden: ["proof", "media"] }],
    };
    const savedPref = await call<UserSidebarPreference>(port, "PATCH", "/api/account/sidebar", {
      cookie: writer.cookie,
      body: prefPayload,
    });
    expect(savedPref.status, savedPref.text).toBe(200);
    expect(savedPref.body).toEqual(prefPayload);

    // Persisted preference is returned on subsequent GET /api/meta calls.
    const metaWithPref = await call<MetaInfo>(port, "GET", "/api/meta", { cookie: writer.cookie });
    expect(metaWithPref.body.account?.sidebarPreference).toEqual(prefPayload);
    // Owner's own sidebarPreference is untouched (strictly per-user!).
    const ownerMeta = await call<MetaInfo>(port, "GET", "/api/meta", { cookie: owner });
    expect(ownerMeta.body.account?.sidebarPreference).toBeUndefined();

    // Deleting the custom role reverts assigned accounts to their built-in baseRole and clears sidebarPolicy.
    const deleted = await call(port, "DELETE", `/api/roles/${created.body.id}`, { cookie: owner });
    expect(deleted.status).toBe(200);
    const metaAfterDelete = await call<MetaInfo>(port, "GET", "/api/meta", { cookie: writer.cookie });
    expect(metaAfterDelete.body.account?.role).toBe("editor");
    expect(metaAfterDelete.body.account?.customRoleId).toBeUndefined();
    expect(metaAfterDelete.body.account?.sidebarPolicy).toBeUndefined();
    expect(metaAfterDelete.body.account?.sidebarPreference).toEqual(prefPayload);
  });
});
