// @vitest-environment happy-dom
/**
 * A new site that was made with one problem (its dependencies didn't
 * install) gets a warning toast; one that was made cleanly doesn't, whatever
 * language the server's closing line is in. The job's `reason` decides, not
 * its English.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Job, ServerEvent } from "@galley/core/types";
import { byText, click, field, renderApp, startServer, type, until, type Rendered } from "../install/harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

async function createAndFinish(finish: Pick<Job, "detail"> & Partial<Pick<Job, "reason">>): Promise<void> {
  let emit: (event: ServerEvent) => void = () => undefined;
  const running: Job = { id: "job-new-site", kind: "create", label: "Création de Harbour Dental", state: "running", progress: 0, startedAt: Date.now() };
  const server = await startServer({
    mode: "local",
    handlers: (handlers, backend) => {
      emit = (event) => backend.emit(event);
      return { ...handlers, "POST /api/sites/create": () => ({ ...running }), "GET /api/jobs/:jobId": () => ({ ...running }) };
    },
  });
  (server.backend as unknown as { secrets: Record<string, unknown> }).secrets.anthropic = { name: "anthropic", configured: false, source: null };
  const siteId = [...server.backend.sites.keys()][0]!;

  page = await renderApp(server, "/new");
  await until(() => expect(page?.text()).toContain("What’s the site called?"));
  await type(field(document, "Site name"), "Harbour Dental");
  await click(byText(document, "button", "Continue"));
  await click(byText(document, "button", "Create the site"));
  await until(() => expect(page?.text()).toContain("Setting up Harbour Dental…"));
  emit({ type: "job", job: { ...running, state: "done", progress: 1, siteId, finishedAt: Date.now(), ...finish } });
  await until(() => expect(window.location.pathname).toBe(`/sites/${siteId}/edit`));
}

describe("a new site's closing line", () => {
  it("brings no warning when the site was made cleanly, in any language", async () => {
    await createAndFinish({ detail: "Le site est prêt." });

    expect(page?.text()).not.toContain("Created, with one problem");
  });

  it("brings a warning with the server's sentence when the dependencies didn't install", async () => {
    await createAndFinish({ detail: "Le site a été créé, mais l’installation de ses dépendances a échoué.", reason: "install-failed" });

    await until(() => expect(page?.text()).toContain("Created, with one problem"));
    expect(page?.text()).toContain("Le site a été créé, mais l’installation de ses dépendances a échoué.");
  });
});
