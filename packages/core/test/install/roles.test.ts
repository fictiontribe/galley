import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { englishOf } from "@galley/core/messages";
import {
  createPeople,
  INSTALL_SCHEMA_VERSION,
  isPresetCompatibleWithPolicy,
  LAST_OWNER,
  MAX_CUSTOM_ROLES,
  MAX_SAVED_SIDEBAR_MODES,
  normalizeSidebarPolicy,
  normalizeUserSidebarPreference,
  openInstallState,
  policyForPreset,
  preferenceForPreset,
  resolveEffectiveSidebar,
  SIDEBAR_ITEM_IDS,
  SIDEBAR_ITEM_META,
  SIDEBAR_PRESET_IDS,
  SIDEBAR_PRESETS,
  STATE_FILE,
  type SidebarItemId,
} from "../../src/install";

const PASSWORD = "correct horse battery staple";
const temps: string[] = [];

function tempHome(prefix: string): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), `galley-roles-${prefix}-`)));
  temps.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

describe("sidebar presets and normalization", () => {
  it("defines 14 canonical sidebar items and 4 prebuilt workspace presets", () => {
    expect(SIDEBAR_ITEM_IDS).toHaveLength(14);
    for (const id of SIDEBAR_ITEM_IDS) {
      expect(SIDEBAR_ITEM_META[id]).toMatchObject({ id, label: expect.any(String), icon: expect.any(String) });
    }
    expect(SIDEBAR_PRESET_IDS).toEqual(["simple", "content", "publisher", "advanced"]);
    expect(SIDEBAR_PRESETS.simple.items).toEqual(["home", "proof", "content", "media"]);
    expect(SIDEBAR_PRESETS.content.items).toEqual(["home", "proof", "content", "media", "forms", "inbox", "brand", "visibility", "languages", "redirects"]);
    expect(SIDEBAR_PRESETS.publisher.items).toEqual(["home", "proof", "content", "media", "inbox", "history", "online"]);
    expect(SIDEBAR_PRESETS.advanced.items).toEqual([...SIDEBAR_ITEM_IDS]);
  });

  it("normalizes RoleSidebarPolicy cleanly: dedupes, filters invalid IDs, enforces non-empty set and hidden bounds", () => {
    const fromPreset = normalizeSidebarPolicy({ preset: "simple", allowCustomizeSidebar: false });
    expect(fromPreset).toEqual({
      preset: "simple",
      allowedItems: ["home", "proof", "content", "media"],
      allowCustomizeSidebar: false,
    });

    const fallback = normalizeSidebarPolicy({ preset: "unknown", allowedItems: ["bogus", 123] });
    expect(fallback.preset).toBe("custom");
    expect(fallback.allowedItems).toEqual(["home", "content"]);
    expect(fallback.allowCustomizeSidebar).toBe(true);

    // If allowedItems does not match the named preset's set, preset normalizes to "custom".
    const mismatched = normalizeSidebarPolicy({
      preset: "simple",
      allowedItems: ["home", "content", "home", "scripts", "invalid-id"],
      defaultOrder: ["scripts", "forms", "home"],
      defaultHidden: ["home", "content", "scripts", "media"],
    });
    expect(mismatched.preset).toBe("custom");
    expect(mismatched.allowedItems).toEqual(["home", "content", "scripts"]);
    expect(mismatched.defaultOrder).toEqual(["scripts", "home", "content"]);
    // Cannot hide every allowed item — "home" is preserved.
    expect(mismatched.defaultHidden).toEqual(["content", "scripts"]);
  });

  it("normalizes UserSidebarPreference and caps savedModes at MAX_SAVED_SIDEBAR_MODES", () => {
    const manyModes = Array.from({ length: MAX_SAVED_SIDEBAR_MODES + 5 }, (_, i) => ({
      id: `m-${i}`,
      name: `Mode ${i}`,
      order: ["home", "media", "bogus"],
      hidden: ["scripts", "scripts"],
    }));
    const pref = normalizeUserSidebarPreference({
      mode: "custom",
      order: ["media", "home", "media", "nope"],
      hidden: ["scripts", "scripts", "nope"],
      savedModes: manyModes,
    });
    expect(pref.order).toEqual(["media", "home"]);
    expect(pref.hidden).toEqual(["scripts"]);
    expect(pref.savedModes).toHaveLength(MAX_SAVED_SIDEBAR_MODES);
    expect(pref.savedModes![0]).toEqual({ id: "m-0", name: "Mode 0", order: ["home", "media"], hidden: ["scripts"] });
  });

  it("checks preset compatibility against a role sidebar policy", () => {
    const simplePolicy = policyForPreset("simple");
    const contentPolicy = policyForPreset("content");
    expect(isPresetCompatibleWithPolicy("simple", simplePolicy)).toBe(true);
    expect(isPresetCompatibleWithPolicy("content", simplePolicy)).toBe(false);
    expect(isPresetCompatibleWithPolicy("advanced", simplePolicy)).toBe(false);
    expect(isPresetCompatibleWithPolicy("simple", contentPolicy)).toBe(true);
    expect(isPresetCompatibleWithPolicy("content", contentPolicy)).toBe(true);
    expect(isPresetCompatibleWithPolicy("publisher", contentPolicy)).toBe(false);
    expect(isPresetCompatibleWithPolicy("advanced", null)).toBe(true);
  });
});

describe("resolveEffectiveSidebar", () => {
  it("NEVER allows items outside policy.allowedItems to appear in visible OR hidden regardless of user preference", () => {
    const policy = normalizeSidebarPolicy({
      preset: "simple",
      allowedItems: ["home", "proof", "content", "media"],
      allowCustomizeSidebar: true,
    });
    // Attacker / stale client preference attempts to force scripts, settings, redirects, and online visible or hidden.
    const pref = normalizeUserSidebarPreference({
      mode: "advanced",
      order: ["settings", "scripts", "media", "redirects", "home", "online", "proof", "content"],
      hidden: ["scripts", "proof", "settings"],
    });
    const effective = resolveEffectiveSidebar(policy, pref);

    expect(effective.visible).toEqual(["media", "home", "content"]);
    expect(effective.hidden).toEqual(["proof"]);
    for (const forbidden of ["forms", "inbox", "scripts", "brand", "visibility", "languages", "history", "online", "redirects", "settings"] as SidebarItemId[]) {
      expect(effective.visible).not.toContain(forbidden);
      expect(effective.hidden).not.toContain(forbidden);
      expect(effective.allowed).not.toContain(forbidden);
      expect(effective.disallowed).toContain(forbidden);
    }
  });

  it("ignores user preferences when policy.allowCustomizeSidebar is false", () => {
    const policy = normalizeSidebarPolicy({
      preset: "custom",
      allowedItems: ["home", "content", "media"],
      defaultOrder: ["content", "home", "media"],
      defaultHidden: ["media"],
      allowCustomizeSidebar: false,
    });
    const pref = normalizeUserSidebarPreference({
      mode: "custom",
      order: ["media", "home", "content"],
      hidden: ["content"],
    });
    const effective = resolveEffectiveSidebar(policy, pref);
    expect(effective.canCustomize).toBe(false);
    expect(effective.visible).toEqual(["content", "home"]);
    expect(effective.hidden).toEqual(["media"]);
  });

  it("preserves newly added canonical items safely at the end of user order and never renders a blank sidebar", () => {
    // Older saved order only mentions 3 items; remaining allowed canonical items appear after them.
    const effective = resolveEffectiveSidebar(null, {
      mode: "custom",
      order: ["media", "proof", "home"],
      hidden: [...SIDEBAR_ITEM_IDS],
    });
    expect(effective.allowed.slice(0, 3)).toEqual(["media", "proof", "home"]);
    expect(effective.allowed).toHaveLength(SIDEBAR_ITEM_IDS.length);
    // Even if preference tried to hide every item, "home" stays visible so the sidebar is never blank.
    expect(effective.visible).toEqual(["home"]);
  });

  it("derives preset visibility from preferenceForPreset cleanly", () => {
    const pref = preferenceForPreset("publisher");
    const effective = resolveEffectiveSidebar(null, pref);
    expect(effective.visible).toEqual(SIDEBAR_PRESETS.publisher.items);
    expect(effective.hidden).toEqual(SIDEBAR_ITEM_IDS.filter((id) => !SIDEBAR_PRESETS.publisher.items.includes(id)));
  });
});

describe("custom roles and sidebar preferences in install.people", () => {
  it("loads an existing install.json without customRoles seamlessly as []", async () => {
    const home = tempHome("compat");
    const legacyState = {
      schema: INSTALL_SCHEMA_VERSION,
      createdAt: "2026-01-01T00:00:00.000Z",
      accounts: [],
      links: [],
      setup: { tokenSha256: null, finishedAt: null },
      sessions: { validAfter: 0, revoked: [] },
      site: null,
      liveUrl: null,
      pendingLiveUrl: null,
      lastBackupAt: null,
      seeded: [],
      tombstones: [],
      providerLogouts: [],
      oidcOnlySince: null,
    };
    writeFileSync(join(home, STATE_FILE), JSON.stringify(legacyState, null, 2));
    const store = await openInstallState(home);
    const people = createPeople(store);
    expect(people.listRoles()).toEqual([]);
  });

  it("supports custom role CRUD, validation, baseRole sync, last-owner invariant, and sidebar preferences", async () => {
    const home = tempHome("crud");
    const store = await openInstallState(home);
    const people = createPeople(store);
    const owner = await people.createOwner({ password: PASSWORD, name: "Sam Owner", email: "sam@example.com" });

    // Built-in role names are rejected case-insensitively.
    await expect(people.createRole(owner.id, { name: "owner", baseRole: "owner", sidebar: policyForPreset("advanced") })).rejects.toThrow(/built-in/i);
    await expect(people.createRole(owner.id, { name: "Editor", baseRole: "editor", sidebar: policyForPreset("content") })).rejects.toThrow(/built-in/i);

    const writer = await people.createRole(owner.id, {
      name: "Simple Writer",
      description: "Drafts only",
      baseRole: "contributor",
      sidebar: policyForPreset("simple"),
    });
    expect(writer.name).toBe("Simple Writer");
    expect(writer.baseRole).toBe("contributor");
    expect(writer.sidebar.allowedItems).toEqual(["home", "proof", "content", "media"]);

    // Case-insensitive duplicate rejected.
    await expect(people.createRole(owner.id, { name: "simple writer", baseRole: "contributor", sidebar: policyForPreset("simple") })).rejects.toThrow(/already exists/i);

    // Invite with custom role -> accepting carries customRoleId and resolves sidebarPolicy in session().
    const { invitation, link } = await people.invite(owner.id, { email: "jo@example.com", role: "editor", customRoleId: writer.id });
    expect(invitation.role).toBe("contributor"); // derived from writer.baseRole!
    expect(invitation.customRoleId).toBe(writer.id);
    expect(invitation.customRoleName).toBe("Simple Writer");

    const joined = await people.useLink(link.code, { password: PASSWORD, name: "Jo Writer" });
    expect(joined.account.role).toBe("contributor");
    expect(joined.account.customRoleId).toBe(writer.id);
    expect(joined.account.customRoleName).toBe("Simple Writer");

    const joSession = people.session(joined.account.id);
    expect(joSession?.sidebarPolicy?.allowedItems).toEqual(["home", "proof", "content", "media"]);
    expect(joSession?.customRoleName).toBe("Simple Writer");

    // Updating the custom role's baseRole syncs Jo's effective account.role.
    const promoted = await people.updateRole(owner.id, writer.id, { baseRole: "editor", name: "Senior Writer" });
    expect(promoted.baseRole).toBe("editor");
    expect(people.get(joined.account.id)?.role).toBe("editor");
    expect(people.get(joined.account.id)?.customRoleName).toBe("Senior Writer");

    // Last-owner invariant: if a custom owner role holds the ONLY enabled owner, demoting that role is refused!
    const customOwnerRole = await people.createRole(owner.id, {
      name: "Lead Owner",
      baseRole: "owner",
      sidebar: policyForPreset("advanced"),
    });
    // Assign Jo to Lead Owner, then switch Sam off so Jo is the last enabled owner.
    await people.change(owner.id, joined.account.id, { customRoleId: customOwnerRole.id });
    expect(people.get(joined.account.id)?.role).toBe("owner");
    await people.change(joined.account.id, owner.id, { disabled: true });
    await expect(people.updateRole(joined.account.id, customOwnerRole.id, { baseRole: "editor" })).rejects.toThrow(englishOf(LAST_OWNER));
    // Re-enable Sam so we can test deleteRole cleanly.
    await people.change(joined.account.id, owner.id, { disabled: false });

    // User saves their own sidebar preference (reordered + hidden + saved custom mode).
    const savedPref = await people.setSidebarPreference(joined.account.id, {
      mode: "custom",
      order: ["proof", "home", "content", "media"],
      hidden: ["media"],
      savedModes: [{ id: "focus", name: "Focus", order: ["home", "content"], hidden: ["proof", "media"] }],
    });
    expect(savedPref.order).toEqual(["proof", "home", "content", "media"]);
    expect(people.session(joined.account.id)?.sidebarPreference).toEqual(savedPref);

    // Deleting the custom role resets assigned accounts' customRoleId while preserving baseRole.
    await people.deleteRole(owner.id, customOwnerRole.id);
    const afterDelete = people.session(joined.account.id);
    expect(afterDelete?.role).toBe("owner");
    expect(afterDelete?.customRoleId).toBeUndefined();
    expect(afterDelete?.sidebarPolicy).toBeUndefined();
    expect(afterDelete?.sidebarPreference).toEqual(savedPref);

    // Cloud direct sidebarPolicy override works on change() even when customRoleId: null is explicitly passed.
    const cloudPolicy = policyForPreset("publisher", false);
    await people.change(owner.id, joined.account.id, {
      role: "editor",
      customRoleId: null,
      customRoleName: "Cloud Publisher",
      sidebarPolicy: cloudPolicy,
    });
    const cloudSession = people.session(joined.account.id);
    expect(cloudSession?.role).toBe("editor");
    expect(cloudSession?.customRoleId).toBeUndefined();
    expect(cloudSession?.customRoleName).toBe("Cloud Publisher");
    expect(cloudSession?.sidebarPolicy).toEqual(cloudPolicy);

    // Reverting to a built-in role with customRoleId: null, customRoleName: null, sidebarPolicy: null clears all three.
    await people.change(owner.id, joined.account.id, {
      role: "editor",
      customRoleId: null,
      customRoleName: null,
      sidebarPolicy: null,
    });
    const clearedSession = people.session(joined.account.id);
    expect(clearedSession?.role).toBe("editor");
    expect(clearedSession?.customRoleId).toBeUndefined();
    expect(clearedSession?.customRoleName).toBeUndefined();
    expect(clearedSession?.sidebarPolicy).toBeUndefined();

    // Re-apply cloudPolicy before testing reload persistence.
    await people.change(owner.id, joined.account.id, {
      role: "editor",
      customRoleId: null,
      customRoleName: "Cloud Publisher",
      sidebarPolicy: cloudPolicy,
    });

    // Reopening from disk preserves custom roles and preferences.
    const reloaded = createPeople(await openInstallState(home));
    expect(reloaded.listRoles().map((r) => r.name)).toEqual(["Senior Writer"]);
    expect(reloaded.session(joined.account.id)?.sidebarPreference).toEqual(savedPref);
  });

  it("enforces MAX_CUSTOM_ROLES limit", async () => {
    const home = tempHome("limit");
    const store = await openInstallState(home);
    const people = createPeople(store);
    const owner = await people.createOwner({ password: PASSWORD, name: "Sam Owner", email: "sam@example.com" });

    for (let i = 1; i <= MAX_CUSTOM_ROLES; i += 1) {
      await people.createRole(owner.id, { name: `Role ${i}`, baseRole: "contributor", sidebar: policyForPreset("simple") });
    }
    await expect(
      people.createRole(owner.id, { name: "One Too Many", baseRole: "contributor", sidebar: policyForPreset("simple") }),
    ).rejects.toThrow(/at most/i);
  });
});
