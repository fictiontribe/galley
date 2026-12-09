/**
 * The redirects screens' server text in the person's language: every sentence
 * is a message said in the request's language (or when a job writes it), with
 * numbers, paths and nested sentences as values, never English pieces. Each
 * case says it in English as main did, then in a test catalog standing in for
 * French.
 */
import { afterEach, describe, expect, it } from "vitest";
import { toolByName } from "../../src/ai/tools/index";
import type { ToolContext } from "../../src/ai/tools/types";
import { GalleyError } from "../../src/errors";
import { format, setCatalogForTests, withLanguage } from "../../src/messages/language";
import { checkRedirects, createRedirectsService, parseRedirects, reviewImport, routesFrom, type Redirect, type RedirectsService } from "../../src/redirects/index";
import { listed } from "../../src/redirects/words";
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

describe("a list of domains", () => {
  it("is parted by commas in English as main did, and as each language writes such a list otherwise", () => {
    const domains = ["a.example", "b.example", "c.example"];
    const inLanguage = (language: "zh-Hans" | "ja" | "ru") => withLanguage({ language, installDefault: null }, () => listed(domains, "comma"));

    expect(listed(domains, "comma")).toBe("a.example, b.example, c.example");
    expect(inLanguage("zh-Hans")).toBe("a.example、b.example、c.example");
    expect(inLanguage("ja")).toBe("a.example、b.example、c.example");
    expect(inLanguage("ru")).toBe("a.example, b.example, c.example");
  });

  it("puts a space between a Chinese or Japanese “and” and an address", () => {
    expect(listed(["/a/", "/b/"], "and")).toBe("/a/ and /b/");
    expect(withLanguage({ language: "zh-Hans", installDefault: null }, () => listed(["/a/", "/b/"], "and"))).toBe("/a/ 和 /b/");
  });
});

describe("the checks", () => {
  const routes = routesFrom([{ url: "/about/", title: "About us" }]);
  const r = (from: string, to: string): Redirect => ({ from, to, status: 301 });
  const list = [r("/a/", "/about/"), r("/a/", "/about/"), r("/Team/", "/about/"), r("/team/", "/about/"), r("/?p=1", "/about/")];
  const messages = () => Object.fromEntries(checkRedirects(list, { routes, host: "netlify" }).map((issue) => [issue.code, issue.message]));

  it("say counts as plurals, addresses as values and lists in the language's own form, the host as a select", () => {
    expect(messages()).toMatchObject({
      duplicate: "/a/ is listed 2 times. Only the first counts.",
      "case-twin": "/Team/ and /team/ differ only in capital letters. Most hosts treat them as different addresses, so both are kept.",
      "from-query": "/?p=1 has a query string. Netlify matches it only when a visitor's query is exactly this.",
    });
    setCatalogForTests("fr", {
      sx004eut: "{from} figure {count, plural, one {# fois} other {# fois}}. Seule la première compte.",
      lhbf8o4g: "{addresses} ne diffèrent que par les majuscules.",
      g5dexuye: "{host, select, cloudflare {{from} : Cloudflare.} netlify {{from} : Netlify.} vercel {{from} : Vercel.} other {{from} : autre.}}",
    });
    expect(inFrench(messages)).toMatchObject({ duplicate: "/a/ figure 2 fois. Seule la première compte.", "case-twin": "/Team/ et /team/ ne diffèrent que par les majuscules.", "from-query": "/?p=1 : Netlify." });
  });

  it("join three case twins as English always did, and as the language does elsewhere", () => {
    const twins = [r("/Team/", "/about/"), r("/team/", "/about/"), r("/TEAM/", "/about/")];
    const twin = () => checkRedirects(twins, { routes, host: "netlify" }).find((issue) => issue.code === "case-twin")?.message;
    expect(twin()).toBe("/Team/ and /team/ and /TEAM/ differ only in capital letters. Most hosts treat them as different addresses, so both are kept.");
    setCatalogForTests("fr", { lhbf8o4g: "{addresses} ne diffèrent que par les majuscules." });
    expect(inFrench(twin)).toBe("/Team/, /team/ et /TEAM/ ne diffèrent que par les majuscules.");
  });

  it("stay English for the assistant and MCP, whatever the person's language", async () => {
    const root = makeSite();

    writeTree(root, { "src/data/redirects.json": '{\n  "redirects": [\n    {"from":"/a/","to":"/about/","status":301},\n    {"from":"/a/","to":"/about/","status":301}\n  ]\n}\n' });
    const { site } = await openSite(root);

    setCatalogForTests("fr", { sx004eut: "{from} figure {count, plural, one {# fois} other {# fois}}." });
    const outcome = await inFrench(() => toolByName("check_redirects")!.run({}, { site, mode: "content" } as unknown as ToolContext));

    expect(JSON.parse(outcome.content as string).issues).toMatchObject([{ code: "duplicate", message: "/a/ is listed 2 times. Only the first counts." }]);
  });
});

describe("reading a pasted list", () => {
  it("says why a line wasn't read, and what was adjusted, in the request's language, keeping the adjustment as a code", () => {
    const text = JSON.stringify([{ from: "about/", to: "/contact/" }, { from: "https://elsewhere.example/x", to: "/y/" }]);
    const read = () => parseRedirects(text, { siteHosts: ["lowfield.example"], trailingSlash: "always" });
    const english = read();

    expect(english.redirects[0]).toMatchObject({ adjusted: ["leading-slash"], notes: ["Added the leading slash."] });
    expect(english.rejected[0]?.reason).toBe("The old address is on elsewhere.example, which isn't this site's address. This site's redirects only see its own addresses.");
    setCatalogForTests("fr", { lkrloz4k: "Barre oblique ajoutée au début.", bccsji7n: "L’ancienne adresse est sur {host}, qui n’est pas l’adresse de ce site." });
    const french = inFrench(read);

    expect(french.redirects[0]).toMatchObject({ adjusted: ["leading-slash"], notes: ["Barre oblique ajoutée au début."] });
    expect(french.rejected[0]?.reason).toBe("L’ancienne adresse est sur elsewhere.example, qui n’est pas l’adresse de ce site.");
  });
});

describe("the import review", () => {
  it("titles each group with a plural, and groups adjusted lines by their code, not their English", () => {
    const text = JSON.stringify([{ from: "a/", to: "/about/", status: 301 }, { from: "b/", to: "/about/", status: 301 }, { from: "/c/", to: "/about/", status: 301 }, { from: "/c/", to: "/about/", status: 301 }]);
    const titles = () => {
      const parsed = parseRedirects(text, { siteHosts: [], trailingSlash: "always" });

      return reviewImport([], parsed, { mode: "add", routes: routesFrom([{ url: "/about/", title: "About us" }]), host: null }).review.problems.map((problem) => problem.title);
    };

    expect(titles()).toEqual(["1 duplicate", "2 lines: added the leading slash"]);
    setCatalogForTests("fr", { wtl1uxmo: "{count, plural, one {# doublon} other {# doublons}}", ua4zckd6: "{count, plural, one {# ligne} other {# lignes}} : barre oblique ajoutée au début", lkrloz4k: "Barre oblique ajoutée au début." });
    expect(inFrench(titles)).toEqual(["1 doublon", "2 lignes : barre oblique ajoutée au début"]);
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

describe("a list file that can't be read", () => {
  it("nests its problem as a sentence of its own in the refusal, said in the same language", async () => {
    const { site, redirects } = await rig({ files: { "src/data/redirects.json": '{\n  "redirects": [{ "from": "old", "to": "/b/", "status": 301 }]\n}\n' } });
    const error = await redirects.save(site, { redirects: [] }).catch((caught: unknown) => caught);

    expect((error as GalleyError).message).toBe("Redirect 1: the old address must be a path starting with “/”. The file itself needs fixing first — a developer can do that — then try again. Nothing was changed.");
    setCatalogForTests("fr", { zuvrv5nk: "Redirection {number} : l’ancienne adresse doit commencer par « / ».", b8t5l868: "{problem} Le fichier doit d’abord être corrigé." });
    expect(format((error as GalleyError).said, "fr")).toBe("Redirection 1 : l’ancienne adresse doit commencer par « / ». Le fichier doit d’abord être corrigé.");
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
    expect(redirects.job(job.id)?.detail).toBe("Cloudflare a maintenant 2 redirections pour www.lowfield.example, lowfield.example.");
  });

  it("says the plan's notes and why a redirect can't go on Cloudflare in the request's language", async () => {
    const fake = createFakeCloudflare();
    const { site, redirects } = await rig({ fake, config: { redirects: { host: "cloudflare", cloudflare: { account: fake.account, hostnames: ["www.lowfield.example"] } } } });

    await redirects.save(site, { redirects: [{ from: "/old-about/", to: "/about/", status: 301 }, { from: "/?p=1", to: "/about/", status: 301 }], baseHash: null });
    setCatalogForTests("fr", { n1sgx0qu: "Elles s’appliquent sur le domaine du site.", ljf477c3: "Bulk Redirects ne lit pas la requête." });
    const plan = await inFrench(() => redirects.cloudflarePlan(site));

    expect(plan.notes.at(-1)).toBe("Elles s’appliquent sur le domaine du site.");
    expect(plan.skipped).toEqual([{ from: "/?p=1", reason: "Bulk Redirects ne lit pas la requête." }]);
  });

  it("says why to set them on Cloudflare when the list is longer than Cloudflare's file takes, its limits as numbers", async () => {
    const fake = createFakeCloudflare();
    const { site, redirects } = await rig({ fake, config: { redirects: { host: "cloudflare", cloudflare: { account: fake.account, hostnames: ["www.lowfield.example"] } } } });
    const list = Array.from({ length: 2001 }, (_, index) => ({ from: `/old-${index}/`, to: "/about/", status: 301 as const }));
    const overview = await redirects.save(site, { redirects: list, baseHash: null });

    expect(overview.cloudflare?.reason).toBe("This list is longer than Cloudflare's file takes (2,000 exact addresses and 100 wildcards), so the extra ones only work if they're set on Cloudflare.");
  });
});
