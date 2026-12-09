/**
 * The redirects screens' server text in the person's language: every sentence
 * is a message said in the request's language (or when a job writes it), with
 * numbers, paths and nested sentences as values, never English pieces. Each
 * case says it in English as main did, then in a test catalog standing in for
 * French.
 */
import { afterEach, describe, expect, it } from "vitest";
import { GalleyError } from "../../src/errors";
import { format, setCatalogForTests, withLanguage } from "../../src/messages/language";
import { createRedirectsService, type RedirectsService } from "../../src/redirects/index";
import { createEventBus } from "../../src/site/index";
import type { Settings } from "../../src/types";
import { disposeAll, makeSite, openSite, sh, tempDir, until, writeTree } from "../site/helpers";
import { createFakeCloudflare, type FakeCloudflare } from "./fake-cloudflare";

const services: RedirectsService[] = [];
const inFrench = <T>(run: () => T): T => withLanguage({ language: "fr", installDefault: null }, run);

afterEach(async () => {
  setCatalogForTests("fr", null);
  while (services.length) services.pop()!.dispose();
  await disposeAll();
});

async function rig(options: { config?: object; fake?: FakeCloudflare } = {}) {
  const bus = createEventBus();
  const root = makeSite();

  if (options.config) {
    writeTree(root, { "galley.config.json": JSON.stringify({ name: "Lowfield Studio", collections: [{ id: "pages", url: "/{slug}/" }], ...options.config }, null, 2) });
    sh(root, "add", "-A");
    sh(root, "commit", "-q", "-m", "Config");
  }
  const { site } = await openSite(root, { events: bus });
  const fake = options.fake;
  const redirects = createRedirectsService({
    home: tempDir("redirects-home-"),
    events: bus,
    settings: { readSecret: async (name) => (fake && name === "cloudflare" ? fake.token : null), get: async () => ({ author: { name: "Test Editor", email: "editor@example.com" } }) as Settings },
    ...(fake ? { fetch: fake.fetch, cloudflareApi: fake.apiBase, pollMs: 1 } : {}),
  });

  services.push(redirects);
  return { site, redirects };
}

describe("refusing a list", () => {
  it("names the redirect by its number, not by an English “Redirect 2”", async () => {
    const { site, redirects } = await rig();
    const error = await redirects.save(site, { redirects: [{ from: "/a/", to: "/b/", status: 301 }, { from: "old", to: "/b/", status: 301 }] }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(GalleyError);
    expect((error as GalleyError).message).toBe("Redirect 2: the old address must start with “/”.");
    setCatalogForTests("fr", { wg3g9wn3: "Redirection n° {number} : l’ancienne adresse doit commencer par « / »." });
    expect(format((error as GalleyError).said, "fr")).toBe("Redirection n° 2 : l’ancienne adresse doit commencer par « / ».");
  });
});

describe("setting the redirects on Cloudflare", () => {
  it("says the job's progress and outcome in the language of the person who started it, the count a plural and the domains a list", async () => {
    const fake = createFakeCloudflare();
    const hostnames = ["www.lowfield.example", "lowfield.example"];
    const { site, redirects } = await rig({ fake, config: { redirects: { host: "cloudflare", cloudflare: { account: fake.account, hostnames } } } });

    await redirects.save(site, { redirects: [{ from: "/old-about/", to: "/about/", status: 301 }], baseHash: null });
    setCatalogForTests("fr", { ebarhecx: "Vérification de Cloudflare…", npa32exd: "Cloudflare a maintenant {count, plural, one {# redirection} other {# redirections}} pour {hostnames}." });
    const plan = await redirects.cloudflarePlan(site);
    const job = await inFrench(() => redirects.cloudflareApply(site, { planId: plan.id }));

    expect(job.detail).toBe("Vérification de Cloudflare…");
    await until(() => redirects.job(job.id)?.state !== "running");
    expect(redirects.job(job.id)?.detail).toBe("Cloudflare a maintenant 2 redirections pour www.lowfield.example et lowfield.example.");
  });
});
