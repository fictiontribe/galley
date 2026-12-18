/**
 * One post at a time over HTTP: the version a person is looking at, and
 * putting exactly that live, now or at a time (workflow/publish-entry.ts).
 */
import { z } from "zod";
import { groupOf, parseEntryKey, parseVersionId, pendingOf, publishEntry, readEntryVersion, type EntryKey, type VersionId } from "@galley/core/workflow";
import type { RouteTable } from "./routes";
import { redactSchedule, schedulesOf, siteOf } from "./schedules";
import * as v from "./validate";

type EntryRouteKey = "GET /api/sites/:siteId/pending" | "GET /api/sites/:siteId/entries/version" | "POST /api/sites/:siteId/entries/publish" | "POST /api/sites/:siteId/entries/schedule";

function branded<T>(parse: (value: unknown) => T | null, problem: string) {
  return z.string().transform((value, ctx) => {
    const parsed = parse(value);

    if (parsed === null) {
      ctx.addIssue({ code: "custom", message: problem });
      return z.NEVER;
    }
    return parsed;
  });
}

const entry = branded<EntryKey>(parseEntryKey, "it isn't a path inside the site");
const version = branded<VersionId>(parseVersionId, "it isn't a version id");

export const entryVersionQuery = z.object({ entry }).strict();
/** Posts it links to that aren't live, to go with it: each with the version read. */
const together = z.array(z.object({ entry, expect: version }).strict()).max(50).optional();

export const publishEntryBody = z.object({ entry, expect: version, together, message: z.string().trim().max(10_000).optional() }).strict();
export const scheduleEntryBody = z
  .object({
    entry,
    expect: version,
    together,
    scheduledAt: z.string().trim().min(1).max(64),
    timezone: z.string().trim().max(100).optional(),
    message: z.string().trim().max(500).optional(),
    deployAfterPublish: z.boolean().optional(),
  })
  .strict();

export const entryRoutes: Pick<RouteTable, EntryRouteKey> = {
  "GET /api/sites/:siteId/pending": async (c, ctx) => pendingOf(await siteOf(c, ctx)),
  "GET /api/sites/:siteId/entries/version": async (c, ctx) => {
    const site = await siteOf(c, ctx);
    const read = await readEntryVersion(site, v.query(c, entryVersionQuery).entry);
    const group = await groupOf(site, read);

    return { entry: read.entry, version: read.id, title: read.title, files: read.files.map((file) => file.path), ...group };
  },
  "POST /api/sites/:siteId/entries/publish": async (c, ctx) => {
    const site = await siteOf(c, ctx);
    const body = await v.body(c, publishEntryBody);

    return publishEntry(site, body, { settings: ctx.services.settings, ...(ctx.services.workflow ? { workflow: ctx.services.workflow } : {}) });
  },
  "POST /api/sites/:siteId/entries/schedule": async (c, ctx) => {
    const site = await siteOf(c, ctx);
    const body = await v.body(c, scheduleEntryBody);

    return redactSchedule(await schedulesOf(ctx).createEntry(site, body));
  },
};
