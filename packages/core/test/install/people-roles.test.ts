/**
 * Custom roles and a person's own sidebar, against real state files: a
 * custom role is an Editor's or a Contributor's rights and the screens it
 * shows; giving one sets the account's role to its base under every rule a
 * role change has (the token, yourself, the last owner, the identity
 * provider) and ends no session; editing one changes no one's rights;
 * deleting one leaves its people their base. A state file with a role, an
 * id or a sidebar that doesn't read still opens.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join as joinPath } from "node:path";
import { describe, expect, it } from "vitest";
import { englishOf } from "../../src/messages/said";
import { GalleyError } from "../../src/errors";
import { CUSTOM_ROLE_LIMITS, DEFAULT_SIDEBAR, collectionRowKey, readSidebarPreference, type AccountRole, type SidebarPreference } from "../../src/install/accounts";
import { ASK_ANOTHER_OWNER, createPeople, CUSTOM_ROLE_GONE, LAST_OWNER, PROVIDER_GIVES_ROLE, TOKEN_ONLY_SWITCHES_OFF, type PeopleOptions } from "../../src/install/people";
import { openInstallState, STATE_FILE } from "../../src/install/state";
import { tempDir } from "./helpers";

const PASSWORD = "correct horse battery staple";
const ISSUER = "https://id.example.com";

/** An install with an owner (Sam); `join` lets someone in through a real invitation, with a role or a custom role. */
async function withOwner(options: PeopleOptions = {}) {
  const home = tempDir("people-roles-");
  const store = await openInstallState(home);
  const people = createPeople(store, options);
  const owner = await people.createOwner({ password: PASSWORD, name: "Sam Owner", email: "sam@example.com" });
  const join = async (email: string, given: { role: AccountRole } | { customRoleId: string }, name: string) => {
    const { link } = await people.invite(owner.id, { email, ...given });

    return (await people.useLink(link.code, { password: PASSWORD, name })).account;
  };
  const browserOf = (accountId: string) => ({ id: `browser-${accountId}`, issuedAt: store.nextIssuedAt(Date.now(), accountId), accountId });
  const stored = (accountId: string) => store.read().accounts.find((account) => account.id === accountId)!;

  return { home, store, people, owner, join, browserOf, stored };
}

async function refusal(promise: Promise<unknown>): Promise<GalleyError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof GalleyError) return error;
    throw error;
  }
  throw new Error("expected a refusal");
}

describe("making a custom role", () => {
  it("bases it on an Editor's or a Contributor's rights, never an owner's", async () => {
    const { people } = await withOwner();

    for (const base of ["owner", "admin"]) {
      expect(await refusal(people.createRole({ name: "Boss", base: base as "editor", screens: [] }))).toMatchObject({ code: "invalid", message: "Base a custom role on Editor or Contributor." });
    }
    expect(people.roles()).toEqual([]);
  });

  it("keeps a tidied name of 1 to 60 characters, counted as a reader counts them, that no built-in or other role here has in any case or width; at most 20 roles", async () => {
    const { home, people } = await withOwner();
    const sixty = "𝒜".repeat(CUSTOM_ROLE_LIMITS.name);
    const made = await people.createRole({ name: ` ${sixty}​\n`, base: "editor", screens: ["media", "forms", "media"] });

    expect(made).toEqual({ id: expect.any(String), name: sixty, base: "editor", screens: ["media", "forms"] });
    expect(createPeople(await openInstallState(home)).roles()).toEqual([made]);
    expect(await refusal(people.createRole({ name: "𝒜".repeat(CUSTOM_ROLE_LIMITS.name + 1), base: "editor", screens: [] }))).toMatchObject({ code: "invalid", message: "Keep the role's name to 60 characters or fewer." });
    const screens = Array.from({ length: CUSTOM_ROLE_LIMITS.screens + 1 }, (_, at) => `screen-${at}`);
    expect(await refusal(people.createRole({ name: "Writers", base: "editor", screens }))).toMatchObject({ code: "invalid", message: "A role shows at most 32 screens." });
    expect(await refusal(people.createRole({ name: " ​ ", base: "editor", screens: [] }))).toMatchObject({ code: "invalid", message: "Give the role a name." });
    expect(await refusal(people.createRole({ name: "Writers", base: "editor", screens: ["Media"] }))).toMatchObject({ code: "invalid" });
    for (const [name, role, english] of [["editor", "editor", "Editor"], ["OWNER", "owner", "Owner"], ["Ｃｏｎｔｒｉｂｕｔｏｒ", "contributor", "Contributor"]] as const) {
      const refused = await refusal(people.createRole({ name, base: "contributor", screens: [] }));

      expect(refused, name).toMatchObject({ code: "conflict", message: `${english} is a built-in role. Give the custom role another name.` });
      // The role goes in as its code, so each language names it its own way.
      expect(refused.said.kind === "message" && refused.said.values, name).toEqual({ role });
    }
    await people.createRole({ name: "Marketing", base: "contributor", screens: [] });
    expect(await refusal(people.createRole({ name: "MARKETING", base: "editor", screens: [] }))).toMatchObject({ code: "conflict", message: "There's a role called “Marketing” here already. Give this one another name." });
    for (let at = people.roles().length; at < CUSTOM_ROLE_LIMITS.roles; at += 1) await people.createRole({ name: `Role ${at}`, base: "contributor", screens: [] });
    expect(await refusal(people.createRole({ name: "One too many", base: "contributor", screens: [] }))).toMatchObject({ code: "conflict" });
    expect(people.roles()).toHaveLength(CUSTOM_ROLE_LIMITS.roles);
  });

  it("refuses a name that passes for a built-in role's or another's (accents, Greek and Cyrillic look-alikes), and one holding controls, half a surrogate pair or a direction override; keeps it composed", async () => {
    const { people } = await withOwner();

    for (const name of ["\u039Fwner", "O\u0301wner", "\u0415ditor", "C\u043Entributor"]) {
      expect(await refusal(people.createRole({ name, base: "editor", screens: [] })), name).toMatchObject({ code: "conflict" });
    }
    for (const name of ["Wri\uD800ter", "Wri\u202Eter", "Writer\u0000", "Wri\u2066ter"]) {
      expect(await refusal(people.createRole({ name, base: "editor", screens: [] })), JSON.stringify(name)).toMatchObject({ code: "invalid", message: "A role's name can't hold control characters, or ones that change the direction of the text." });
    }
    expect((await people.createRole({ name: "Cafe\u0301s", base: "editor", screens: [] })).name).toBe("Caf\u00E9s");
    for (const name of ["Cafes", "\u0421af\u00E9s", "CAF\u00C9S"]) {
      expect(await refusal(people.createRole({ name, base: "editor", screens: [] })), name).toMatchObject({ code: "conflict" });
    }
    expect(people.roles().map((role) => role.name)).toEqual(["Caf\u00E9s"]);
  });
});

describe("giving someone a custom role", () => {
  it("sets their role to its base and keeps the id, in one write; they stay signed in; a built-in role or null takes it off", async () => {
    const { people, owner, join, browserOf, stored, store } = await withOwner();
    const ed = await join("ed@example.com", { role: "editor" }, "Ed");
    const writers = await people.createRole({ name: "Writers", base: "contributor", screens: ["media"] });
    const eds = browserOf(ed.id);
    let writes = 0;
    const update = store.update;

    store.update = (change) => {
      writes += 1;
      return update(change);
    };
    const { before, after } = await people.change(owner.id, ed.id, { customRoleId: writers.id });

    store.update = update;
    expect(writes).toBe(1);
    expect(before.customRoleId).toBeUndefined();
    expect(after).toMatchObject({ role: "contributor", customRoleId: writers.id });
    expect(stored(ed.id)).toMatchObject({ role: "contributor", customRoleId: writers.id });
    expect(store.sessionValid(eds)).toBe(true);
    expect(people.session(ed.id)).toMatchObject({ role: "contributor", access: ["edit"], customRoleId: writers.id, customRole: writers });
    expect(people.list().accounts.find((account) => account.id === ed.id)).toMatchObject({ customRoleId: writers.id });
    // A change of anything else keeps it.
    expect((await people.change(owner.id, ed.id, { email: "ed2@example.com" })).after.customRoleId).toBe(writers.id);
    // A role and a custom role together only when the role is its base.
    expect(await refusal(people.change(owner.id, ed.id, { role: "editor", customRoleId: writers.id }))).toMatchObject({ code: "invalid" });
    expect((await people.change(owner.id, ed.id, { role: "contributor", customRoleId: writers.id })).after.customRoleId).toBe(writers.id);
    // Null: no custom role, the same role.
    expect((await people.change(owner.id, ed.id, { customRoleId: null })).after).toEqual(expect.objectContaining({ role: "contributor" }));
    expect(stored(ed.id).customRoleId).toBeUndefined();
    // A built-in role on its own takes it off too.
    await people.change(owner.id, ed.id, { customRoleId: writers.id });
    expect((await people.change(owner.id, ed.id, { role: "editor" })).after.customRoleId).toBeUndefined();
    expect(stored(ed.id)).toMatchObject({ role: "editor" });
    expect(stored(ed.id).customRoleId).toBeUndefined();
    // The role and null together: that role, no custom role (what Galley Cloud sends).
    await people.change(owner.id, ed.id, { customRoleId: writers.id });
    expect((await people.change(owner.id, ed.id, { role: "editor", customRoleId: null })).after).toEqual(expect.objectContaining({ role: "editor" }));
    expect(stored(ed.id).customRoleId).toBeUndefined();
    expect(store.sessionValid(eds)).toBe(true);
    expect(await refusal(people.change(owner.id, ed.id, { customRoleId: "no-such-role" }))).toMatchObject({ code: "not-found", message: englishOf(CUSTOM_ROLE_GONE) });
  });

  it("to the last owner is refused with nothing written; nobody gives themselves one; the token gives none; another owner is demoted by one", async () => {
    const { people, owner, join, store, stored } = await withOwner();
    const ed = await join("ed@example.com", { role: "editor" }, "Ed");
    const role = await people.createRole({ name: "Writers", base: "editor", screens: [] });
    const file = readFileSync(store.file, "utf8");

    expect(await refusal(people.change(ed.id, owner.id, { customRoleId: role.id }))).toMatchObject({ code: "conflict", message: englishOf(LAST_OWNER) });
    expect(await refusal(people.change(owner.id, owner.id, { customRoleId: role.id }))).toMatchObject({ code: "conflict", message: englishOf(ASK_ANOTHER_OWNER) });
    for (const input of [{ customRoleId: role.id }, { customRoleId: null }, { disabled: true, customRoleId: role.id }]) {
      expect(await refusal(people.change(null, ed.id, input))).toMatchObject({ code: "forbidden", message: englishOf(TOKEN_ONLY_SWITCHES_OFF) });
    }
    expect(readFileSync(store.file, "utf8")).toBe(file);
    const second = await join("olive@example.com", { role: "owner" }, "Olive");

    expect((await people.change(owner.id, second.id, { customRoleId: role.id })).after).toMatchObject({ role: "editor", customRoleId: role.id });
    expect(stored(second.id).role).toBe("editor");
  });
});

describe("changing and deleting a custom role", () => {
  it("a change is to its name and screens only: nobody's role, session or invitation changes", async () => {
    const { people, owner, join, browserOf, stored, store } = await withOwner();
    const role = await people.createRole({ name: "Writers", base: "editor", screens: ["media"] });
    const other = await people.createRole({ name: "Reviewers", base: "editor", screens: [] });
    const ed = await join("ed@example.com", { customRoleId: role.id }, "Ed");
    const { link } = await people.invite(owner.id, { email: "cy@example.com", customRoleId: role.id });
    const eds = browserOf(ed.id);
    const linksBefore = store.read().links;

    expect(await people.changeRole(role.id, { name: "Copy", screens: ["forms", "brand"] })).toEqual({ before: role, after: { id: role.id, name: "Copy", base: "editor", screens: ["forms", "brand"] } });
    expect(stored(ed.id)).toMatchObject({ role: "editor", customRoleId: role.id });
    expect(store.read().links).toEqual(linksBefore);
    expect(store.sessionValid(eds)).toBe(true);
    expect(people.session(ed.id)?.customRole).toEqual({ id: role.id, name: "Copy", base: "editor", screens: ["forms", "brand"] });
    // Its own name in another case is its own; another role's is not.
    expect((await people.changeRole(role.id, { name: "COPY" })).after.name).toBe("COPY");
    expect(await refusal(people.changeRole(role.id, { name: "reviewers" }))).toMatchObject({ code: "conflict" });
    expect(await refusal(people.changeRole("no-such-role", { name: "Anything" }))).toMatchObject({ code: "not-found", message: englishOf(CUSTOM_ROLE_GONE) });
    expect(people.roles().map((one) => one.id)).toEqual([role.id, other.id]);
    expect(people.checkLink(link.code)).toMatchObject({ kind: "invitation", role: "editor" });
  });

  it("a deletion takes it off everyone and every open invitation in the same write; they keep its base and stay signed in", async () => {
    const { people, owner, join, browserOf, stored, store } = await withOwner();
    const role = await people.createRole({ name: "Writers", base: "contributor", screens: ["media"] });
    const cy = await join("cy@example.com", { customRoleId: role.id }, "Cy");
    const { invitation } = await people.invite(owner.id, { email: "di@example.com", customRoleId: role.id });
    const cys = browserOf(cy.id);

    expect(invitation).toMatchObject({ role: "contributor", customRoleId: role.id });
    expect(await people.removeRole(role.id)).toEqual({ role, people: 1 });
    expect(people.roles()).toEqual([]);
    expect(stored(cy.id)).toMatchObject({ role: "contributor" });
    expect(stored(cy.id).customRoleId).toBeUndefined();
    expect(store.read().links.find((link) => link.id === invitation.id)).toMatchObject({ role: "contributor" });
    expect(store.read().links.find((link) => link.id === invitation.id)?.customRoleId).toBeUndefined();
    expect(store.sessionValid(cys)).toBe(true);
    expect(people.session(cy.id)?.customRole).toBeUndefined();
    expect(await refusal(people.removeRole(role.id))).toMatchObject({ code: "not-found", message: englishOf(CUSTOM_ROLE_GONE) });
  });
});

describe("an invitation with a custom role", () => {
  it("makes an account with its base and the custom role; one taken away meanwhile makes a plain account with the base; a deleted one can't be invited with", async () => {
    const { people, owner, store } = await withOwner();
    const role = await people.createRole({ name: "Writers", base: "editor", screens: [] });
    const other = await people.createRole({ name: "Reviewers", base: "contributor", screens: [] });
    const first = await people.invite(owner.id, { email: "ed@example.com", customRoleId: role.id });
    const second = await people.invite(owner.id, { email: "cy@example.com", customRoleId: other.id });
    const third = await people.invite(owner.id, { email: "di@example.com", customRoleId: role.id });

    expect(first.invitation).toMatchObject({ role: "editor", customRoleId: role.id });
    expect(Object.fromEntries(people.list().invitations.map((one) => [one.email, one.customRoleId]))).toEqual({ "ed@example.com": role.id, "cy@example.com": other.id, "di@example.com": role.id });
    expect((await people.useLink(first.link.code, { password: PASSWORD, name: "Ed" })).account).toMatchObject({ role: "editor", customRoleId: role.id });
    await people.removeRole(other.id);
    const cy = (await people.useLink(second.link.code, { password: PASSWORD, name: "Cy" })).account;

    expect(cy.role).toBe("contributor");
    expect(cy.customRoleId).toBeUndefined();
    // A link left holding a role whose base isn't its role (an older version, a hand edit) gives the role alone.
    await store.update((draft) => {
      draft.links.find((link) => link.id === third.invitation.id)!.role = "contributor";
    });
    const di = (await people.useLink(third.link.code, { password: PASSWORD, name: "Di" })).account;

    expect(di.role).toBe("contributor");
    expect(store.read().accounts.find((account) => account.id === di.id)?.customRoleId).toBeUndefined();
    expect(await refusal(people.invite(owner.id, { email: "fay@example.com", customRoleId: other.id }))).toMatchObject({ code: "not-found", message: englishOf(CUSTOM_ROLE_GONE) });
  });
});

describe("with an identity provider", () => {
  it("someone who signs in through it takes a custom role based on the role it gives them, and no other", async () => {
    const { people, owner, join, store, stored } = await withOwner({ providerConfigured: true });
    const ed = await join("ed@example.com", { role: "editor" }, "Ed");
    const same = await people.createRole({ name: "Writers", base: "editor", screens: [] });
    const lower = await people.createRole({ name: "Reviewers", base: "contributor", screens: [] });

    await store.update((draft) => {
      draft.accounts.find((account) => account.id === ed.id)!.identity = { issuer: ISSUER, subject: "ed" };
    });
    expect((await people.change(owner.id, ed.id, { customRoleId: same.id })).after).toMatchObject({ role: "editor", customRoleId: same.id });
    expect(await refusal(people.change(owner.id, ed.id, { customRoleId: lower.id }))).toMatchObject({ code: "conflict", message: englishOf(PROVIDER_GIVES_ROLE) });
    expect(stored(ed.id)).toMatchObject({ role: "editor", customRoleId: same.id });
    // With the provider taken away, the role is the editor's own again: any custom role.
    expect((await createPeople(store).change(owner.id, ed.id, { customRoleId: lower.id })).after).toMatchObject({ role: "contributor", customRoleId: lower.id });
  });

  it("a sign-in or a link that changes the role takes the custom role off; one that keeps the role keeps it", async () => {
    const { people, owner, join, stored } = await withOwner({ providerConfigured: true });
    const signIn = (role: AccountRole) => people.signInThroughProvider({ issuer: ISSUER, subject: "pat", name: "Pat", email: "pat@example.com", role, issuedAt: Date.now() });
    const pat = await signIn("editor");
    const role = await people.createRole({ name: "Writers", base: "editor", screens: [] });

    if (!pat.ok) throw new Error("sign-in refused");
    await people.change(owner.id, pat.account.id, { customRoleId: role.id });
    await signIn("editor");
    expect(stored(pat.account.id)).toMatchObject({ role: "editor", customRoleId: role.id });
    await signIn("contributor");
    expect(stored(pat.account.id).role).toBe("contributor");
    expect(stored(pat.account.id).customRoleId).toBeUndefined();
    const ed = await join("ed@example.com", { customRoleId: role.id }, "Ed");

    await people.linkIdentity(ed.id, { issuer: ISSUER, subject: "ed" }, { role: "editor" });
    expect(stored(ed.id)).toMatchObject({ role: "editor", customRoleId: role.id });
    await people.linkIdentity(ed.id, { issuer: ISSUER, subject: "ed-2" }, { role: "contributor", replace: true });
    expect(stored(ed.id).role).toBe("contributor");
    expect(stored(ed.id).customRoleId).toBeUndefined();
  });
});

describe("what a person is shown", () => {
  it("their custom role only while its base is their role: a pair left behind some other way reads as none", async () => {
    const { people, join, store } = await withOwner();
    const role = await people.createRole({ name: "Writers", base: "contributor", screens: ["media"] });
    const cy = await join("cy@example.com", { customRoleId: role.id }, "Cy");

    expect(people.session(cy.id)).toMatchObject({ role: "contributor", customRoleId: role.id, customRole: role });
    await store.update((draft) => {
      draft.accounts.find((account) => account.id === cy.id)!.role = "editor";
    });
    const session = people.session(cy.id)!;

    expect(session).toMatchObject({ role: "editor", access: ["edit", "publish"] });
    expect(session.customRole).toBeUndefined();
    expect(session.customRoleId).toBeUndefined();
    expect(people.list().accounts.find((account) => account.id === cy.id)?.customRoleId).toBeUndefined();
  });

  it("their own sidebar: kept as far as it reads, cleared by null, and never in the list or anyone else's session", async () => {
    const { home, people, owner, join } = await withOwner();
    const ed = await join("ed@example.com", { role: "editor" }, "Ed");
    const mine: SidebarPreference = { showing: { kind: "saved", name: "Mine" }, custom: { order: ["brand", collectionRowKey("posts")], hidden: ["scripts"] }, saved: [{ name: "Mine", order: ["media"], hidden: [] }] };

    expect(people.session(ed.id)?.sidebar).toBeNull();
    await people.updateProfile(ed.id, { sidebar: { ...mine, custom: { order: ["brand", "brand", collectionRowKey("posts")], hidden: ["scripts"] } } });
    expect(people.session(ed.id)?.sidebar).toEqual(mine);
    expect(people.session(owner.id)?.sidebar).toBeNull();
    expect(JSON.stringify(people.list())).not.toContain("sidebar");
    expect(createPeople(await openInstallState(home)).session(ed.id)?.sidebar).toEqual(mine);
    await people.updateProfile(ed.id, { sidebar: null });
    expect(people.session(ed.id)?.sidebar).toBeNull();
  });

  it("keeps a saved view's name composed and readable: one holding controls or a direction override is dropped, and the same name in another form is one view", () => {
    const view = (name: string) => ({ name, order: [], hidden: [] });
    const read = readSidebarPreference({ ...DEFAULT_SIDEBAR, saved: [view("Cafe\u0301"), view("CAF\u00C9"), view("A\u202EB"), view("Nul\u0000"), view("Half\uD800"), view("Mine")] });

    expect(read.saved.map((saved) => saved.name)).toEqual(["Caf\u00E9", "Mine"]);
  });

  it("is never larger than the server takes: the last saved views go first, and keys are short whatever a collection is called", () => {
    const keys = Array.from({ length: 100 }, (_, at) => collectionRowKey(`a collection called ${"x".repeat(at)} café`));
    const big: SidebarPreference = { showing: { kind: "saved", name: "View 9" }, custom: { order: keys, hidden: keys }, saved: Array.from({ length: 10 }, (_, at) => ({ name: `View ${at}`, order: keys, hidden: keys })) };
    const read = readSidebarPreference(big);

    expect(keys.every((key) => /^c:[0-9a-f]{8}$/.test(key))).toBe(true);
    expect(JSON.stringify(read).length).toBeLessThanOrEqual(16_000);
    expect(read.custom).toEqual(big.custom);
    expect(read.saved.map((saved) => saved.name)).toEqual(big.saved.slice(0, read.saved.length).map((saved) => saved.name));
    expect(read.showing).toEqual(DEFAULT_SIDEBAR.showing);
    expect(readSidebarPreference(read)).toEqual(read);
  });
});

describe("a state file kept by an older version or edited by hand", () => {
  it("opens with a role that doesn't read, an owner-based role, an id that doesn't read and a sidebar that doesn't read: each is dropped as far as it doesn't", async () => {
    const { home, people, owner, join } = await withOwner();
    const role = await people.createRole({ name: "Writers", base: "editor", screens: ["media"] });
    const ed = await join("ed@example.com", { customRoleId: role.id }, "Ed");
    const file = joinPath(home, STATE_FILE);
    const state = JSON.parse(readFileSync(file, "utf8")) as { customRoles: unknown[]; accounts: Array<{ id: string; customRoleId?: unknown; sidebar?: unknown }> };

    state.customRoles.push({ id: "boss", name: "Boss", base: "owner", screens: [] }, { id: "shouty", name: "Shouty", base: "editor", screens: ["MEDIA"] }, "not a role", { name: "No id", base: "editor", screens: [] });
    state.accounts.find((account) => account.id === ed.id)!.customRoleId = "not an id!";
    state.accounts.find((account) => account.id === owner.id)!.sidebar = { showing: { kind: "saved", name: "Gone" }, custom: { order: ["brand", 7, "NOT A KEY"], hidden: "scripts" }, saved: [{ name: "  " }, { name: "Mine", order: ["media"], hidden: [] }, 3] };
    writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`);
    const again = createPeople(await openInstallState(home));

    expect(again.roles()).toEqual([role]);
    expect(again.session(ed.id)).toMatchObject({ role: "editor" });
    expect(again.session(ed.id)?.customRole).toBeUndefined();
    expect(again.session(owner.id)?.sidebar).toEqual({ showing: DEFAULT_SIDEBAR.showing, custom: { order: ["brand"], hidden: [] }, saved: [{ name: "Mine", order: ["media"], hidden: [] }] });
    writeFileSync(file, `${JSON.stringify({ ...state, customRoles: "not a list" }, null, 2)}\n`);
    expect(createPeople(await openInstallState(home)).roles()).toEqual([]);
  });

  it("opens one #143 wrote: its roles, policies and preferences are dropped, and everyone keeps their role", async () => {
    const { home, join } = await withOwner();
    const ed = await join("ed@example.com", { role: "contributor" }, "Ed");
    const file = joinPath(home, STATE_FILE);
    const state = JSON.parse(readFileSync(file, "utf8")) as { customRoles: unknown[]; accounts: Array<Record<string, unknown>> };
    const policy = { preset: "simple", allowedItems: ["home", "proof", "content", "media"], allowCustomizeSidebar: true };

    state.customRoles = [{ id: "role_writer1", name: "Writer", description: "", baseRole: "contributor", sidebar: policy, createdAt: "2026-12-07T21:00:00.000Z", updatedAt: "2026-12-07T21:00:00.000Z" }];
    Object.assign(state.accounts.find((account) => account.id === ed.id)!, { customRoleId: "role_writer1", customRoleName: "Writer", sidebarPolicy: policy, sidebarPreference: { mode: "simple", order: ["media"], hidden: [] } });
    writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`);
    const again = createPeople(await openInstallState(home));

    expect(again.roles()).toEqual([]);
    expect(again.session(ed.id)).toMatchObject({ role: "contributor", sidebar: null });
    expect(again.session(ed.id)?.customRole).toBeUndefined();
  });
});
