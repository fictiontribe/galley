/**
 * One deploy runs per site at a time. A production deploy asked for while one
 * is running waits for the run after it, and gets that run's record.
 */
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { createDeployService, type DeployTarget } from "../../src/deploy/index";
import type { DeploySourceInput } from "../../src/deploy/types";
import { createEventBus } from "../../src/site/index";
import type { Settings, SiteService } from "../../src/types";
import { disposeAll, openSite } from "../site/helpers";
import { cleanupAll, sh, tempDir, until, writeTree } from "../workspace/helpers";

afterEach(disposeAll);
afterAll(cleanupAll);

/** A host that deploys from the published version; the first deploy waits until `release` is called. */
function heldHost() {
  const commits: Array<string | null> = [];
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const info = {
    id: "held-host",
    name: "Held Host",
    blurb: "Deploys from the published version.",
    recommended: false,
    credentials: [],
    keySteps: [],
    keyUrl: "https://held-host.example",
    keyGrants: "",
    accountNoun: "account",
    accountHelp: "",
    previewNote: "",
    limits: { maxFiles: 1000, maxFileBytes: null, maxTotalBytes: null },
    pricingUrl: "https://held-host.example/pricing",
    domainsUrl: "https://held-host.example/domains",
  };
  const target: DeployTarget = {
    id: "held-host",
    name: "Held Host",
    apiBase: "https://api.held-host.example",
    credentials: [],
    info,
    connect: async () => ({ accounts: [{ id: "acct-1", name: "Default" }] }),
    checkProject: async (_ctx, { name }) => ({ name, available: true, existing: false, productionUrl: `https://${name}.example.net` }),
    ensureProject: async (_ctx, { name }) => ({ project: name, productionUrl: `https://${name}.example.net` }),
    deploy: async () => {
      throw new Error("deploy() is not used by a host that deploys from the published version");
    },
    async deployFromSource(_ctx, input: DeploySourceInput) {
      commits.push(input.commit);
      const run = commits.length;

      if (run === 1) await held;
      return { id: `rel-${run}`, url: `https://${input.project}.example.net`, kind: input.kind, createdAt: new Date(Date.UTC(2026, 9, run)).toISOString() };
    },
  };

  return { target, commits, release };
}

async function setUp() {
  const root = tempDir("deploy-queue-site-");

  writeTree(root, { "galley.config.json": JSON.stringify({ name: "Queue Site" }, null, 2), "content/index.md": "---\ntitle: Home\n---\nFirst.\n" });
  sh(root, "init", "-q", "-b", "main");
  sh(root, "add", "-A");
  sh(root, "commit", "-q", "-m", "First version");
  const host = heldHost();
  const bus = createEventBus();
  const deploy = createDeployService({
    home: tempDir("deploy-queue-home-"),
    settings: {
      readSecret: async () => null,
      get: async () => ({ author: { name: "Test Editor", email: "editor@example.com" } }) as Settings,
      setSecret: async (name) => ({ name, configured: false, source: null }),
    },
    events: bus,
    targets: [host.target],
    env: {},
  });
  const { site } = await openSite(root, { events: bus });

  await deploy.configure(site, { target: "held-host", account: "acct-1", project: "queue-site" });
  sh(root, "commit", "-qam", "Set up the host");
  return { root, site, deploy, host };
}

describe("production deploys asked for while one is running", () => {
  it("wait for the run after it and get that run's record, with the version published meanwhile", async () => {
    const { root, site, deploy, host } = await setUp();
    const first = sh(root, "rev-parse", "HEAD");
    const running = deploy.run(site, { kind: "production" });

    await until(() => host.commits.length === 1);
    writeTree(root, { "content/index.md": "---\ntitle: Home\n---\nSecond.\n" });
    sh(root, "commit", "-qam", "Second version");
    const second = sh(root, "rev-parse", "HEAD");
    const queued = [deploy.run(site, { kind: "production" }), deploy.run(site, { kind: "production" })];

    host.release();
    expect(await running).toMatchObject({ id: "rel-1", commit: first });
    expect(await Promise.all(queued)).toMatchObject([
      { id: "rel-2", commit: second },
      { id: "rel-2", commit: second },
    ]);
    expect(host.commits).toEqual([first, second]);
  });

  it("fail when the site is no longer set up to go online by the time the run after would start", async () => {
    const { site, deploy, host } = await setUp();
    let setUpForHost = true;
    const changing: SiteService = { ...site, model: async () => ({ ...(await site.model()), ...(setUpForHost ? {} : { deploy: undefined }) }) };
    const running = deploy.run(changing, { kind: "production" });

    await until(() => host.commits.length === 1);
    const queued = expect(deploy.run(changing, { kind: "production" })).rejects.toMatchObject({ reason: "not-set-up" });

    // Asked for after the one above, so it returns once that one has been queued too.
    await deploy.start(changing, { kind: "production" });
    setUpForHost = false;
    host.release();
    await running;
    await queued;
    expect(host.commits).toHaveLength(1);
  });
});
