/**
 * Scheduled publishing over HTTP: list, create, reschedule, unschedule,
 * publish now, and generate the static GitHub rebuild workflow.
 */
import { z } from "zod";
import type { ScheduledRelease, ScheduledReleaseResponse, ScheduleService } from "@galley/core/schedules";
import type { SiteService } from "@galley/core/types";
import { notFound } from "./errors";
import type { RouteContext, RouteTable } from "./routes";
import * as v from "./validate";
import { proofPaths } from "@galley/core/workflow";
import { GalleyError, say } from "@galley/core";

type ScheduleRouteKey =
  | "GET /api/sites/:siteId/schedules"
  | "POST /api/sites/:siteId/schedules"
  | "PATCH /api/sites/:siteId/schedules/:scheduleId"
  | "POST /api/sites/:siteId/schedules/:scheduleId/run"
  | "POST /api/sites/:siteId/schedules/:scheduleId/cancel"
  | "POST /api/sites/:siteId/schedules/workflow";

export const createScheduleBody = z
  .object({
    message: z.string().trim().max(500).optional(),
    paths: z.array(z.string().min(1).max(1024)).max(500).optional(),
    scheduledAt: z.string().trim().min(1).max(64),
    timezone: z.string().trim().max(100).optional(),
    deployAfterPublish: z.boolean().optional(),
    // Sent by older clients; scheduling never changes a file.
    holdOutOfWorkingTree: z.boolean().optional(),
  })
  .strict();

export const updateScheduleBody = z
  .object({
    scheduledAt: z.string().trim().min(1).max(64).optional(),
    timezone: z.string().trim().max(100).optional(),
    message: z.string().trim().min(1).max(500).optional(),
    deployAfterPublish: z.boolean().optional(),
  })
  .strict();

export const cancelScheduleBody = z
  .object({
    // Sent by older clients, and ignored.
    restoreToProof: z.boolean().optional(),
  })
  .strict();

export const scheduleWorkflowBody = z
  .object({
    cron: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

/** The server's scheduler. Never one of the routes' own: its releases would be kept apart from the ones the sites hold. */
export function schedulesOf(ctx: RouteContext): ScheduleService {
  // i18n: When this server was started without scheduled publishing.
  if (!ctx.services.schedules) throw new GalleyError("unconfigured", say({ id: "wma3c3m5", defaultMessage: "Scheduled publishing isn't available on this server." }));
  return ctx.services.schedules;
}

export async function siteOf(c: Parameters<RouteTable["GET /api/sites/:siteId"]>[0], ctx: RouteContext): Promise<SiteService> {
  const site = await ctx.services.registry.get(c.req.param("siteId") ?? "");

  if (!site) throw notFound(say({ id: "cc8ldvtk", defaultMessage: "That site isn't open here. Open it again from the Sites screen." }));
  return site;
}

/** Never expose raw file snapshot bytes (`contentBase64`), or the process taking a release live (`claimedBy`), over HTTP responses. */
export function redactSchedule({ claimedBy: _claimedBy, ...release }: ScheduledRelease): ScheduledReleaseResponse {
  return {
    ...release,
    files: release.files.map(({ contentBase64: _contentBase64, ...meta }) => meta),
  };
}

export const scheduleRoutes: Pick<RouteTable, ScheduleRouteKey> = {
  "GET /api/sites/:siteId/schedules": async (c, ctx) => {
    const site = await siteOf(c, ctx);

    return { items: (await schedulesOf(ctx).list(site)).map(redactSchedule) };
  },
  "POST /api/sites/:siteId/schedules": async (c, ctx) => {
    const site = await siteOf(c, ctx);
    const body = await v.body(c, createScheduleBody);

    // Posts are scheduled from their own page (POST /entries/schedule). Releases saved before that still go live as saved.
    return redactSchedule(await schedulesOf(ctx).create(site, { ...body, paths: await proofPaths(site, body.paths, "schedule", body.scheduledAt) }));
  },
  "PATCH /api/sites/:siteId/schedules/:scheduleId": async (c, ctx) => {
    const site = await siteOf(c, ctx);
    const body = await v.body(c, updateScheduleBody);

    return redactSchedule(await schedulesOf(ctx).update(site, c.req.param("scheduleId") ?? "", body));
  },
  "POST /api/sites/:siteId/schedules/:scheduleId/run": async (c, ctx) => {
    const site = await siteOf(c, ctx);

    return redactSchedule(await schedulesOf(ctx).runNow(site, c.req.param("scheduleId") ?? ""));
  },
  "POST /api/sites/:siteId/schedules/:scheduleId/cancel": async (c, ctx) => {
    const site = await siteOf(c, ctx);

    await v.body(c, cancelScheduleBody);
    return redactSchedule(await schedulesOf(ctx).cancel(site, c.req.param("scheduleId") ?? ""));
  },
  "POST /api/sites/:siteId/schedules/workflow": async (c, ctx) => {
    const site = await siteOf(c, ctx);
    const body = await v.body(c, scheduleWorkflowBody);

    return schedulesOf(ctx).setupWorkflow(site, body.cron);
  },
};
