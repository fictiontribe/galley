/**
 * The redirects screens' server text in the person's language: every sentence
 * is a message said in the request's language (or when a job writes it), with
 * numbers, paths and nested sentences as values, never English pieces. Each
 * case says it in English as main did, then in a test catalog standing in for
 * French.
 */
import { afterEach, describe, expect, it } from "vitest";
import { GalleyError } from "../../src/errors";
import { format, setCatalogForTests } from "../../src/messages/language";
import { createRedirectsService, type RedirectsService } from "../../src/redirects/index";
import { createEventBus } from "../../src/site/index";
import type { Settings } from "../../src/types";
import { disposeAll, makeSite, openSite, tempDir } from "../site/helpers";

const services: RedirectsService[] = [];

afterEach(async () => {
  setCatalogForTests("fr", null);
  while (services.length) services.pop()!.dispose();
  await disposeAll();
});

async function rig() {
  const bus = createEventBus();
  const { site } = await openSite(makeSite(), { events: bus });
  const redirects = createRedirectsService({
    home: tempDir("redirects-home-"),
    events: bus,
    settings: { readSecret: async () => null, get: async () => ({ author: { name: "Test Editor", email: "editor@example.com" } }) as Settings },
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
