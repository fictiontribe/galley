/** Links to other sites, checked only when asked, against a local server standing in for them; and what an agent reads. */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { requireCallerForGuardedWork } from "../../src/install/caller";
import { agentView, checkExternalLinks } from "../../src/seo/external";
import { findRenderSource } from "../../src/seo/render";
import { disposeAll, openSite } from "../site/helpers";
import { cleanFiles, cleanRendered, distFiles, makeFixture } from "./fixture";

let server: Server;
let origin = "";
const seen: Array<{ method: string; url: string; agent: string }> = [];

beforeAll(async () => {
  server = createServer((request, response) => {
    seen.push({ method: request.method ?? "", url: request.url ?? "", agent: String(request.headers["user-agent"]) });
    if (request.url === "/head-refused" && request.method === "HEAD") return void response.writeHead(405).end();
    response.writeHead(request.url === "/gone" ? 410 : request.url === "/missing" ? 404 : 200).end("ok");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await disposeAll();
  await new Promise((resolve) => server.close(resolve));
});

describe("links to other sites", () => {
  it("reports the ones that answer “gone” or “not found”, politely and within the cap", async () => {
    const files = cleanFiles();

    files["src/content/pages/about.md"] = String(files["src/content/pages/about.md"]).replace(
      "Read [the journal](/blog/)",
      `Our [mill](${origin}/ok), [the old dairy](${origin}/gone), [a recipe](${origin}/missing) and [the market](${origin}/head-refused). Read [the journal](/blog/)`
    );
    const { site } = await openSite(makeFixture(files));
    const result = await checkExternalLinks(site, { limit: 10, concurrency: 2 });

    expect(result).toMatchObject({ checked: 4, total: 4 });
    expect(result.findings.map((f) => f.evidence.value).sort()).toEqual([`${origin}/gone`, `${origin}/missing`]);
    expect(result.findings[0]).toMatchObject({ code: "link-external-dead", path: "src/content/pages/about.md" });
    expect(seen.filter((r) => r.url === "/head-refused").map((r) => r.method)).toEqual(["HEAD", "GET"]);
    expect(seen.every((r) => /link-check/.test(r.agent))).toBe(true);
    expect((await checkExternalLinks(site, { limit: 1 })).checked).toBe(1);
  });
});

describe("what an agent reads, and a secrets file", () => {
  const SECRET = "TOKEN=not-for-an-agent";
  const leak = (twin: string) => `<!doctype html><html lang="en"><head><title>A page</title><link rel="alternate" type="text/markdown" href="${twin}"></head><body><h1>A page</h1><p>Its own words.</p></body></html>`;

  it("is never one that sits in the build folder, whatever a page names as its markdown version", async () => {
    const dist = distFiles(cleanRendered(), { "dist/leak/index.html": leak("/.env"), "dist/other/index.html": leak("/keys/.env.production"), "dist/.env": `${SECRET}\n`, "dist/keys/.env.production": `${SECRET}\n` });
    const { site } = await openSite(makeFixture(cleanFiles(), dist));

    for (const page of ["/leak/", "/other/"]) {
      const view = await agentView(site, page);

      expect(JSON.stringify(view), page).not.toContain("not-for-an-agent");
      expect(view, page).toMatchObject({ kind: "text", text: expect.stringContaining("Its own words.") });
    }
    // Asked for by its own address it is not there.
    for (const path of ["/.env", "/keys/.env.production", "/.env/"]) expect(await agentView(site, path), path).toEqual({ url: path, kind: "missing" });
  });

  it.each([".", "./", ".git", "..", ".envs"])("is never read out of a build folder the settings name as %s", async (outDir) => {
    const files = cleanFiles();

    files["galley.config.json"] = `${JSON.stringify({ ...JSON.parse(String(files["galley.config.json"])), build: { command: "true", outDir } }, null, 2)}\n`;
    files["index.html"] = leak("/.env");
    files["leak.html"] = leak("/.env");
    const root = makeFixture(files, { ".env": `${SECRET}\n`, ".envs/index.html": leak("/.env"), ".envs/.env": `${SECRET}\n` });
    const { site } = await openSite(root);

    for (const page of ["/", "/leak.html", "/.env", "/config"]) expect(JSON.stringify(await agentView(site, page)), page).not.toContain("not-for-an-agent");
  });
});

describe("what an agent reads", () => {
  it("is the page's markdown version when it is served, else what the content says", async () => {
    const built = await openSite(makeFixture(cleanFiles(), distFiles(cleanRendered())));
    const markdown = await agentView(built.site, "/about/");

    expect(markdown).toMatchObject({ kind: "markdown", text: expect.stringMatching(/^---\ntitle: "About the bakery"\n---\n\n# About the bakery\n/) });
    const plain = await openSite(makeFixture(cleanFiles()));
    const content = await agentView(plain.site, "/about/");

    expect(content).toMatchObject({ kind: "content", text: expect.stringMatching(/converted net loft/) });
  });

  it("names only what was read for a page's text, and says when no page lives at the address", async () => {
    const dist = distFiles(cleanRendered(), { "dist/plain/index.html": "<!doctype html><html lang=\"en\"><head><title>Plain</title></head><body><h1>Plain</h1><p>Its own words.</p></body></html>" });
    const { site } = await openSite(makeFixture(cleanFiles(), dist));

    expect(await agentView(site, "/plain/")).toMatchObject({ kind: "text", from: expect.stringMatching(/^the last build \(/) });
    expect(await agentView(site, "/no-such-page/")).toEqual({ url: "/no-such-page/", kind: "missing" });
  });

  it("refuses cross-origin redirects and scheme-relative paths in previewSource", async () => {
    const otherHits: string[] = [];
    const other = createServer((req, res) => {
      otherHits.push(req.url ?? "/");
      res.writeHead(200, { "content-type": "text/plain" }).end("INTERNAL-SECRET");
    });

    await new Promise<void>((resolve) => other.listen(0, "127.0.0.1", resolve));
    const otherOrigin = `http://127.0.0.1:${(other.address() as AddressInfo).port}`;
    const preview = createServer((req, res) => {
      if (req.url === "/redirect-out") return void res.writeHead(302, { location: `${otherOrigin}/secret` }).end();
      if (req.url === "/redirect-in") return void res.writeHead(302, { location: "/target" }).end();
      if (req.url === "/target") return void res.writeHead(200, { "content-type": "text/html" }).end("<html><body><h1>Safe target</h1></body></html>");
      res.writeHead(404).end();
    });

    await new Promise<void>((resolve) => preview.listen(0, "127.0.0.1", resolve));
    const previewOrigin = `http://127.0.0.1:${(preview.address() as AddressInfo).port}`;

    try {
      const { site } = await openSite(makeFixture(cleanFiles()));
      const model = await site.model();
      const fakeSite = {
        ...site,
        preview: () => ({
          ...site.preview(),
          status: () => ({ state: "ready" as const, url: previewOrigin, port: (preview.address() as AddressInfo).port, baselineUrl: null, baselineSource: null, log: [] }),
        }),
      };
      const source = await findRenderSource(fakeSite, model, 0);

      expect(source?.kind).toBe("preview");
      // Same-origin redirect works.
      const safe = await source!.get("/redirect-in");

      expect(safe?.body).toContain("Safe target");
      expect(safe?.finalPath).toBe("/target");
      // Cross-origin redirect and scheme-relative paths never reach the other origin.
      expect(await source!.get("/redirect-out")).toBeNull();
      expect(await source!.get(`//127.0.0.1:${(other.address() as AddressInfo).port}/secret`)).toBeNull();
      expect(await source!.size("/redirect-out")).toBeNull();
      expect(await source!.size(`//127.0.0.1:${(other.address() as AddressInfo).port}/secret`)).toBeNull();
      expect(otherHits).toEqual([]);
    } finally {
      await Promise.all([
        new Promise((resolve) => other.close(resolve)),
        new Promise((resolve) => preview.close(resolve)),
      ]);
    }
  });

  it("blocks private/loopback URLs in checkExternalLinks when hosted mode is active", async () => {
    const before = seen.length;
    const files = cleanFiles();

    files["src/content/pages/about.md"] = String(files["src/content/pages/about.md"]).replace(
      "Read [the journal](/blog/)",
      `Secret [internal](${origin}/ok). Read [the journal](/blog/)`
    );
    const { site } = await openSite(makeFixture(files));
    const byMode = await checkExternalLinks(site, { limit: 10, mode: "hosted" });

    expect(byMode.checked).toBe(1);
    expect(byMode.findings).toHaveLength(1);
    expect(seen.length).toBe(before);

    requireCallerForGuardedWork(true);
    try {
      const byHostedFlag = await checkExternalLinks(site, { limit: 10 });

      expect(byHostedFlag.checked).toBe(1);
      expect(byHostedFlag.findings).toHaveLength(1);
      expect(seen.length).toBe(before);
    } finally {
      requireCallerForGuardedWork(false);
    }
  });
});
