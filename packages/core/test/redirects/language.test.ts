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

async function rig(options: { config?: object; fake?: FakeCloudflare; files?: Record<string, string> } = {}) {
  const bus = createEventBus();
  const root = makeSite();

  if (options.config || options.files) {
    writeTree(root, { ...options.files, ...(options.config ? { "galley.config.json": JSON.stringify({ name: "Lowfield Studio", collections: [{ id: "pages", url: "/{slug}/" }], ...options.config }, null, 2) } : {}) });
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

describe("the overview", () => {
  it("says the host suggestion and the WordPress import's list in the request's language", async () => {
    const { site, redirects } = await rig({ files: { "netlify.toml": "[build]\n", "wordpress-import/_redirects": "/old-about/ /about/ 301\n" } });
    const english = await redirects.overview(site);

    expect(english.host.suggestion).toEqual({ id: "netlify", reason: "This site has a netlify.toml file, so it looks like it's on Netlify." });
    expect(english.imports).toMatchObject([{ path: "wordpress-import/_redirects", label: "The WordPress import's redirects" }]);
    setCatalogForTests("fr", { y22zn82y: "Ce site a un fichier netlify.toml : il semble être sur Netlify.", os7ivavi: "Redirections du rapatriement WordPress" });
    const french = await inFrench(() => redirects.overview(site));

    expect(french.host.suggestion?.reason).toBe("Ce site a un fichier netlify.toml : il semble être sur Netlify.");
    expect(french.imports[0]?.label).toBe("Redirections du rapatriement WordPress");
  });
});

describe("setting the redirects on Cloudflare", () => {
  it("says the job's progress and outcome in the language of the person who started it, the count a plural and the domains a list", async () => {
    const fake = createFakeCloudflare();
    const hostnames = ["www.lowfield.example", "lowfield.example"];
    const { site, redirects } = await rig({ fake, config: { redirects: { host: "cloudflare", cloudflare: { account: fake.account, hostnames } } } });

    await redirects.save(site, { redirects: [{ from: "/old-about/", to: "/about/", status: 301 }], baseHash: null });
    setCatalogForTests("fr", { czuc1ml6: "Le fichier qui accompagne le site couvre déjà cette liste." });
    expect((await inFrench(() => redirects.overview(site))).cloudflare?.reason).toBe("Le fichier qui accompagne le site couvre déjà cette liste.");
    setCatalogForTests("fr", { ebarhecx: "Vérification de Cloudflare…", npa32exd: "Cloudflare a maintenant {count, plural, one {# redirection} other {# redirections}} pour {hostnames}." });
    const plan = await redirects.cloudflarePlan(site);
    const job = await inFrench(() => redirects.cloudflareApply(site, { planId: plan.id }));

    expect(job.detail).toBe("Vérification de Cloudflare…");
    await until(() => redirects.job(job.id)?.state !== "running");
    expect(redirects.job(job.id)?.detail).toBe("Cloudflare a maintenant 2 redirections pour www.lowfield.example et lowfield.example.");
  });

  it("says why to set them on Cloudflare when the list is longer than Cloudflare's file takes, its limits as numbers", async () => {
    const fake = createFakeCloudflare();
    const { site, redirects } = await rig({ fake, config: { redirects: { host: "cloudflare", cloudflare: { account: fake.account, hostnames: ["www.lowfield.example"] } } } });
    const list = Array.from({ length: 2001 }, (_, index) => ({ from: `/old-${index}/`, to: "/about/", status: 301 as const }));
    const overview = await redirects.save(site, { redirects: list, baseHash: null });

    expect(overview.cloudflare?.reason).toBe("This list is longer than Cloudflare's file takes (2,000 exact addresses and 100 wildcards), so the extra ones only work if they're set on Cloudflare.");
  });
});
