// /releases.json: the release feed a hosted install reads when an owner presses Check now on People and
// server (and every six hours with GALLEY_UPDATE_CHECK=1). packages/core/src/install/updates.ts parses it.
// It names the version this site is built from, so deploy the site only once that release is published.
import type { APIRoute } from "astro";
import { readRepoFile, site, version } from "../lib/site";

/** The date of `version`'s heading in CHANGELOG.md (`## 0.5.4 — 2026-12-17`), when it has one. */
function releasedOn(changelog: string | null): string | null {
  const heading = new RegExp(`^## ${version.replaceAll(".", "\\.")} — (\\d{4}-\\d{2}-\\d{2})\\s*$`, "m");

  return changelog?.match(heading)?.[1] ?? null;
}

/** The data folder's layout version (INSTALL_SCHEMA_VERSION): a newer one tells owners to download a backup first. */
function schemaVersion(): number | null {
  const match = readRepoFile("packages/core/src/install/types.ts")?.match(/export const INSTALL_SCHEMA_VERSION\s*=\s*(\d+)/);

  return match ? Number(match[1]) : null;
}

export const GET: APIRoute = () => {
  const feed = {
    latest: version,
    publishedAt: releasedOn(readRepoFile("CHANGELOG.md")),
    releaseUrl: `${site.repository}/releases/tag/v${version}`,
    schemaVersion: schemaVersion(),
  };

  return new Response(`${JSON.stringify(feed, null, 2)}\n`, { headers: { "Content-Type": "application/json; charset=utf-8" } });
};
