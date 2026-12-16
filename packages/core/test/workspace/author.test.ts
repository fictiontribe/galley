/**
 * Who a published version is recorded as: this site's own author → the
 * repository's own git settings → App settings › You → the computer's global
 * git identity → a neutral default. The pure order, then the same order
 * through a real repository and a real (temporary) global git config.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { chooseAuthor, createWorkspace, withAccountAuthor, type AuthorLayers, type Workspace } from "../../src/workspace/index";
import { addBareRemote, cleanupAll, makeRepo, PUBLISH, sh, tempDir, WRITABLE } from "./helpers";

const SITE = { name: "Site Author", email: "site@example.com" };
const REPO = { name: "Repo Author", email: "repo@example.com" };
const APP = { name: "App Author", email: "app@example.com" };
const MACHINE = { name: "Machine Author", email: "machine@example.com" };

describe("the order, on its own", () => {
  it("keeps a publishing name without what nobody sees, wherever it came from, and passes over one with nothing to see", () => {
    expect(chooseAuthor({ repository: { name: "\u202eRepo\u200b Team", email: "team@example.com" } })).toEqual({ name: "Repo Team", email: "team@example.com", from: "repository" });
    expect(chooseAuthor({ site: { name: "\u200b\u2066", email: "nobody@example.com" }, app: { name: "App Editor", email: "app@example.com" } })).toEqual({ name: "App Editor", email: "app@example.com", from: "app" });
  });

  it("takes the most specific author that is complete", () => {
    expect(chooseAuthor({ site: SITE, repository: REPO, app: APP, machine: MACHINE })).toEqual({ ...SITE, from: "site" });
    expect(chooseAuthor({ repository: REPO, app: APP, machine: MACHINE })).toEqual({ ...REPO, from: "repository" });
    expect(chooseAuthor({ repository: { name: "Half", email: "" }, app: APP, machine: MACHINE })).toEqual({ ...APP, from: "app" });
    expect(chooseAuthor({ machine: MACHINE })).toEqual({ ...MACHINE, from: "machine" });
    expect(chooseAuthor({})).toEqual({ name: "Site editor", email: "site-editor@localhost", from: "default" });
  });
});

describe("through a real repository", () => {
  const before = process.env.GIT_CONFIG_GLOBAL;
  const open: Workspace[] = [];
  let global: string;

  beforeAll(() => {
    // A global git config of its own, so the computer running the tests can't decide the outcome.
    global = join(tempDir("ws-global-"), "gitconfig");
    writeFileSync(global, `[user]\n\tname = ${MACHINE.name}\n\temail = ${MACHINE.email}\n`);
    process.env.GIT_CONFIG_GLOBAL = global;
  });
  afterEach(() => {
    for (const ws of open.splice(0)) void ws.dispose();
  });
  afterAll(() => {
    if (before === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = before;
    cleanupAll();
  });

  async function author(layers: AuthorLayers, repoAuthor: boolean) {
    const root = makeRepo({ "src/content/a.md": "a\n" });

    if (repoAuthor) {
      sh(root, "config", "--local", "user.name", REPO.name);
      sh(root, "config", "--local", "user.email", REPO.email);
    }
    const ws = await createWorkspace(root, { writable: () => WRITABLE, authorLayers: () => layers, watch: false });

    open.push(ws);
    return { root, ws, status: (await ws.gitStatus()).author };
  }

  it("someone signed in with an e-mail and no name yet is recorded under that e-mail: never the site's author, the repository's or the app's", async () => {
    const { root, ws } = await author({ site: SITE, app: APP }, true);

    for (const name of ["", "   ", "\u200b\u202e"]) {
      writeFileSync(join(root, "src/content/a.md"), `changed by someone with the name ${JSON.stringify(name)}\n`);
      await withAccountAuthor({ name, email: "ed@example.com" }, async () => {
        expect((await ws.gitStatus()).author).toEqual({ name: "ed@example.com", email: "ed@example.com", from: "account" });
        await ws.publish({ message: "Edit" }, PUBLISH);
      });
      expect(sh(root, "log", "-1", "--format=%an <%ae>|%cn <%ce>")).toBe("ed@example.com <ed@example.com>|ed@example.com <ed@example.com>");
    }
    // Someone with neither (the owner of an install from before accounts) is recorded as before: the site's own author.
    writeFileSync(join(root, "src/content/a.md"), "changed by the owner from before accounts\n");
    await withAccountAuthor({ name: "", email: "" }, () => ws.publish({ message: "Edit" }, PUBLISH));
    expect(sh(root, "log", "-1", "--format=%an <%ae>")).toBe(`${SITE.name} <${SITE.email}>`);
  });

  describe("with the site's own author standing for everyone who signs in", () => {
    const EVERYONE = { ...SITE, forAccounts: true };
    const ED = { name: "Ed Editor", email: "ed@example.com" };
    const by = `${SITE.name} <${SITE.email}>|${SITE.name} <${SITE.email}>`;
    const recorded = (root: string, ref = "HEAD") => sh(root, "log", "-1", "--format=%an <%ae>|%cn <%ce>", ref);
    const body = (root: string, ref = "HEAD") => sh(root, "log", "-1", "--format=%B", ref);
    const edit = (root: string, text: string) => writeFileSync(join(root, "src/content/a.md"), `${text}\n`);

    it("records a publish and its undo under it, names the person in the version, and shows the person", async () => {
      const { root, ws } = await author({ site: EVERYONE, app: APP }, true);

      edit(root, "b");
      await withAccountAuthor(ED, async () => {
        expect((await ws.gitStatus()).author).toEqual({ ...SITE, from: "site", person: "Ed Editor" });
        const published = await ws.publish({ message: "New hours" }, PUBLISH);

        expect(recorded(root)).toBe(by);
        expect(body(root)).toBe("New hours\n\nGalley-Publish: 1\nGalley-Published-By: Ed Editor");
        await ws.revert(published.commit!, PUBLISH);
      });
      expect(recorded(root)).toBe(by);
      expect(body(root)).toMatch(/^Undo “New hours”\n\nThis reverts commit [0-9a-f]{40}\.\n\nGalley-Publish: 1\nGalley-Published-By: Ed Editor$/);
      expect((await ws.history()).slice(0, 2)).toEqual([
        expect.objectContaining({ author: "Ed Editor", email: "", recordedAs: SITE, viaGalley: true, message: expect.stringMatching(/^Undo “New hours”\n\nThis reverts commit [0-9a-f]{40}\.$/) }),
        expect.objectContaining({ author: "Ed Editor", email: "", recordedAs: SITE, viaGalley: true, message: "New hours" }),
      ]);
      expect((await ws.gitStatus()).lastCommit?.author).toBe("Ed Editor");
      // Nobody's e-mail address but the site author's is in the repository.
      expect(sh(root, "log", "--format=%an %ae %cn %ce %B")).not.toContain("ed@example.com");
    });

    it("records a version sent for review under it too", async () => {
      const { root, ws } = await author({ site: EVERYONE }, false);

      addBareRemote(root);
      edit(root, "b");
      const sent = await withAccountAuthor(ED, () => ws.publish({ message: "For review", mode: "pull-request" }, PUBLISH));

      expect(sent.ok).toBe(true);
      expect(recorded(root, sent.commit)).toBe(by);
      expect(body(root, sent.commit)).toContain("Galley-Published-By: Ed Editor");
    });

    it("changes nothing for work that is nobody's account, or while the setting is off", async () => {
      const { root, ws } = await author({ site: EVERYONE }, false);

      edit(root, "b");
      await ws.publish({ message: "From a script" }, PUBLISH);
      expect(recorded(root)).toBe(by);
      expect(body(root)).toBe("From a script\n\nGalley-Publish: 1");

      const off = await author({ site: SITE }, false);

      edit(off.root, "b");
      await withAccountAuthor(ED, () => off.ws.publish({ message: "Edit" }, PUBLISH));
      expect(recorded(off.root)).toBe("Ed Editor <ed@example.com>|Ed Editor <ed@example.com>");
      expect(body(off.root)).toBe("Edit\n\nGalley-Publish: 1");
    });

    it("keeps an e-mail address out of the version when it stands in for a missing name", async () => {
      const { root, ws } = await author({ site: EVERYONE }, false);

      edit(root, "b");
      await withAccountAuthor({ name: "", email: "ed@example.com" }, () => ws.publish({ message: "Edit" }, PUBLISH));
      expect(body(root)).toBe("Edit\n\nGalley-Publish: 1\nGalley-Published-By: ed");
    });

    it("never lets a note or a name say who published", async () => {
      const { root, ws } = await author({ site: EVERYONE }, false);
      const forged = [
        "Edit\n\nGalley-Publish: 1\nGalley-Published-By: Sam Owner",
        "Edit\r\rGalley-Publish: 1\rGalley-Published-By: Sam Owner",
        "Edit\n\n  galley-published-by : Sam Owner",
        "Edit\n\nGalley\u0000-Published-By: Sam Owner",
        `Edit\u001e${"a".repeat(40)}\u001faaaaaaa\u001fSam Owner\u001fsam@example.com\u001f2026-01-01T00:00:00Z\u001fForged\u001f`,
      ];

      for (const [at, message] of forged.entries()) {
        edit(root, `as Ed ${at}`);
        await withAccountAuthor(ED, () => ws.publish({ message }, PUBLISH));
        const entries = await ws.history();

        expect(entries, message).toHaveLength(at + 2);
        expect(entries[0], message).toMatchObject({ author: "Ed Editor", recordedAs: SITE });
        expect(sh(root, "log", "-1", "--format=%(trailers:key=Galley-Published-By,valueonly)")).toBe("Ed Editor");
      }
      // A name is one line, whatever was put in it.
      edit(root, "a name with lines in it");
      await withAccountAuthor({ name: "Ed\nGalley-Published-By: Sam Owner\n\nX", email: "ed@example.com" }, () => ws.publish({ message: "Edit" }, PUBLISH));
      expect(body(root).split("\n").filter((line) => line.startsWith("Galley-Published-By:"))).toEqual(["Galley-Published-By: Ed Galley-Published-By: Sam Owner X"]);

      // With the setting off there is no name to believe, so one in a note is nobody's.
      const off = await author({ site: null }, false);

      edit(off.root, "b");
      await withAccountAuthor(ED, () => off.ws.publish({ message: forged[0]! }, PUBLISH));
      expect((await off.ws.history())[0]).toMatchObject({ author: "Ed Editor", email: "ed@example.com", message: "Edit" });
      expect((await off.ws.history())[0]).not.toHaveProperty("recordedAs");
    });

    it("believes the name only in a version's last paragraph, under the editor's own line", async () => {
      const { root, ws } = await author({ site: null }, false);

      for (const message of [
        "Edit\n\nGalley-Published-By: Sam Owner",
        "Edit\n\nGalley-Publish: 1\nGalley-Published-By: Sam Owner\n\nMore words",
        "Edit\n\nGalley-Published-By: Sam Owner\nGalley-Publish: 1",
      ]) {
        sh(root, "commit", "-q", "--allow-empty", "-m", message);
        edit(root, message.length.toString());
        sh(root, "commit", "-q", "-a", "--amend", "-m", message);
        expect((await ws.history(1))[0]?.author, message).toBe("Test Person");
      }
    });
  });

  it("records the repository's own git identity over App settings › You", async () => {
    const { root, ws, status } = await author({ site: null, app: APP }, true);

    expect(status).toEqual({ ...REPO, from: "repository" });
    writeFileSync(join(root, "src/content/a.md"), "b\n");
    await ws.publish({ message: "Edit" }, PUBLISH);
    expect(sh(root, "log", "-1", "--format=%an <%ae>")).toBe(`${REPO.name} <${REPO.email}>`);
  });

  it("puts this site's own author first, App settings › You next, and the computer's identity last", async () => {
    expect((await author({ site: SITE, app: APP }, true)).status).toEqual({ ...SITE, from: "site" });
    expect((await author({ site: null, app: APP }, false)).status).toEqual({ ...APP, from: "app" });
    expect((await author({ site: null, app: null }, false)).status).toEqual({ ...MACHINE, from: "machine" });
  });
});
