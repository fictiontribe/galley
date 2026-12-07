/**
 * What is left behind (tests 65 to 67): the shapes of
 * current code-host keys cut whole, no key on any disk the editor writes, and
 * none in anything it says or shows.
 */
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { scrubLine } from "../../src/install/secrets";
import { cutKeptKeys, forgetCutValues, rememberRepositoryKey } from "../../src/workspace/key-shapes";
import { redactRemoteUrl } from "../../src/workspace/remote";
import type { ServerEvent } from "../../src/types";
import { anyFileHolds, editPage, hostedSite, IS_LINUX, realFormatKey, wait } from "./reach-helpers";

afterEach(() => forgetCutValues());

/** Every 24-character run of `key`: none may appear anywhere. */
function pieces(key: string): string[] {
  const out: string[] = [];

  for (let i = 0; i + 24 <= key.length; i += 7) out.push(key.slice(i, i + 24));
  out.push(key.slice(-24));
  return out;
}

describe("65: a real-format key", () => {
  for (const length of [520, 800]) {
    it(`is cut whole at ${length} characters: in a log line, by redactRemoteUrl, after "remote: ", inside an address, at the end of a sentence`, () => {
      const key = realFormatKey(length);

      expect(key).toMatch(/^ghs_\d{7}_[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
      expect(key.length).toBe(length);
      const texts = [
        `Repository: the code host said ${key}`,
        `remote: ${key}`,
        `fatal: unable to access 'https://x-access-token:${key}@git.example.com/o/s.git/': 401`,
        `fatal: repository 'https://git.example.com/${key}/o/s.git/' not found`,
        `The key was ${key}.`,
      ];

      for (const text of texts) {
        for (const cut of [scrubLine(text), redactRemoteUrl(text)]) {
          for (const piece of pieces(key)) expect(cut, text.slice(0, 40)).not.toContain(piece);
        }
      }
      expect(scrubLine(`remote: ${key}`)).toBe("remote: [redacted]");
      expect(redactRemoteUrl(`The key was ${key}`)).toBe("The key was ");
      // The shape of a fine-grained and a GitLab key, with dots, too.
      expect(scrubLine(`a github_pat_${"A1b2_".repeat(12)} b`)).toBe("a [redacted] b");
      expect(scrubLine(`a glpat-${"x1.Y2".repeat(5)} b`)).toBe("a [redacted] b");
    });
  }

  it("a key the editor was given is cut by value even when no shape knows it", () => {
    rememberRepositoryKey("plain-key-with-no-shape-0042");
    expect(cutKeptKeys("detail: plain-key-with-no-shape-0042 refused")).toBe("detail: [redacted] refused");
    expect(scrubLine("plain-key-with-no-shape-0042")).toBe("[redacted]");
  });
});

describe.runIf(IS_LINUX)("66, 67: nothing left behind, nothing said", () => {
  it("66: no key anywhere under the data folder or GALLEY_MIRROR_DIR, also while a push is held open", async () => {
    const hosted = await hostedSite();
    const site = await hosted.site();
    let held: string | null = null;

    hosted.host.intercept = (req) => {
      if (req.method === "POST" && req.url?.includes("receive-pack") && held === null) {
        // While the push waits here, the data folder is what a backup would take.
        held = anyFileHolds([hosted.target.home, hosted.target.mirror], hosted.key) ?? "none";
      }
      return false;
    };
    editPage(hosted.checkout);
    expect(await site.publish({ message: "Held" })).toMatchObject({ pushed: true });
    expect(held).toBe("none");
    expect(anyFileHolds([hosted.target.home, hosted.target.mirror], hosted.key)).toBeNull();
  });

  it("67: the log, every job and event, every result and error carry no key, whole or in part, and no value of the program's variables", async () => {
    const key = realFormatKey(520);
    const vault = "vault-credential-value-0067";
    const hosted = await hostedSite({
      connect: false,
      body: (_unused, marker) => `echo run >> '${marker}'\n[ -e '${marker}.fail' ] && { echo "token was ${key} and ${vault}" >&2; exit 1; }\nprintf 'password=${key}\\n'`,
      env: { GALLEY_SITE_TOKEN_COMMAND_ENV: "VAULT_TOKEN", VAULT_TOKEN: vault },
    });

    hosted.host.judge = (_user, password) => (password === key ? "ok" : 401);
    const said: string[] = [];
    const events: ServerEvent[] = [];
    const unsubscribe = hosted.target.events.subscribe((event) => events.push(event));
    const job = await hosted.target.install.connect({ repository: hosted.address, access: "token" });

    await hosted.target.install.idle();
    said.push(JSON.stringify(hosted.target.install.job(job.id)));
    const site = await hosted.site();

    editPage(hosted.checkout);
    said.push(JSON.stringify(await site.publish({ message: "Leak check" })));
    said.push(JSON.stringify(await site.checkGit()));
    // A failing hook that prints the key, a refusal, and a program that fails printing it.
    const { writeFileSync, chmodSync, mkdirSync } = await import("node:fs");

    mkdirSync(join(hosted.checkout, ".git", "hooks"), { recursive: true });
    writeFileSync(join(hosted.checkout, ".git", "hooks", "pre-push"), `#!/bin/sh\necho "hook saw ${key}" >&2\nexit 1\n`);
    chmodSync(join(hosted.checkout, ".git", "hooks", "pre-push"), 0o755);
    editPage(hosted.checkout);
    said.push(JSON.stringify(await site.publish({ message: "Hook leak" })));
    writeFileSync(`${hosted.marker}.fail`, "");
    hosted.host.judge = () => 401;
    await wait(20);
    said.push(JSON.stringify(await site.checkGit()));
    said.push(JSON.stringify(await site.send()));
    unsubscribe();
    said.push(...hosted.target.log, ...hosted.target.notices, ...events.map((event) => JSON.stringify(event)));
    const all = said.join("\n");

    expect(all.length).toBeGreaterThan(100);
    for (const piece of pieces(key)) expect(all).not.toContain(piece);
    expect(all).not.toContain(vault);
    expect(hosted.target.log.join("\n")).toMatch(/exited with 1/);
  });
});
