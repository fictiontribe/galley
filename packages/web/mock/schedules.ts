/**
 * In-memory scheduled publishing for the mock server and live /demo/.
 * Seeds one realistic upcoming scheduled release on the first site so visitors
 * immediately see scheduled publishing in action. As in the engine, a release
 * holds its paths and never writes the working files when it is made or
 * unscheduled.
 */
import type { ScheduledFileSnapshot, ScheduledRelease } from "@galley/core/schedules/types";
import type { HeldChange } from "@galley/core/types";
import type { Handlers, MockBackend } from "./backend.ts";
import { MockError } from "./site.ts";

type ScheduleRouteKey =
  | "GET /api/sites/:siteId/schedules"
  | "POST /api/sites/:siteId/schedules"
  | "PATCH /api/sites/:siteId/schedules/:scheduleId"
  | "POST /api/sites/:siteId/schedules/:scheduleId/run"
  | "POST /api/sites/:siteId/schedules/:scheduleId/cancel"
  | "POST /api/sites/:siteId/schedules/workflow";

function tomorrowMorningIso(daysAhead = 2): string {
  const date = new Date(Date.now() + daysAhead * 86_400_000);
  date.setHours(9, 0, 0, 0);
  return date.toISOString();
}

/** One post's release, as the post's own Schedule… makes it: the post's file, sealed as it is now, and the new media its text uses. */
export interface MockEntrySchedule {
  entry: string;
  title: string;
  version: string;
  media: string[];
  /** New posts it links to that go live with it. */
  together?: Array<{ entry: string; title: string; version: string; media: string[] }>;
  scheduledAt: string;
  timezone?: string;
  message: string;
  deployAfterPublish?: boolean;
}

export function createMockSchedules(mock: MockBackend): {
  handlers: Pick<Handlers, ScheduleRouteKey>;
  held: (siteId: string) => HeldChange[];
  scheduleEntry: (siteId: string, input: MockEntrySchedule) => ScheduledRelease;
} {
  const bySite = new Map<string, ScheduledRelease[]>();
  const firstSite = [...mock.sites.values()][0];

  if (firstSite) {
    const samplePath = firstSite.allPaths().find((p) => p.endsWith(".md")) ?? "src/content/journal/spring-issue.md";
    const existing = firstSite.read(samplePath);
    const sampleContent = existing
      ? existing.toString("utf8")
      : "---\ntitle: Spring Issue Launch\n---\n\nOur spring issue arrives this week.\n";
    const seeded: ScheduledRelease = {
      id: "sched-spring01",
      siteId: firstSite.id,
      createdAt: new Date(Date.now() - 3_600_000).toISOString(),
      scheduledAt: tomorrowMorningIso(2),
      timezone: "America/Los_Angeles",
      message: "Publish spring issue announcement",
      author: mock.settings.author,
      deployAfterPublish: true,
      state: "scheduled",
      files: [
        {
          path: samplePath,
          status: existing ? "modified" : "added",
          summary: "Update Spring Issue announcement",
          contentBase64: Buffer.from(sampleContent, "utf8").toString("base64"),
        },
      ],
    };
    bySite.set(firstSite.id, [seeded]);
  }

  function listOf(siteId: string): ScheduledRelease[] {
    return (bySite.get(siteId) ?? []).slice().sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt));
  }

  /** The paths waiting releases hold, each with whether its working file is still the one scheduled. */
  function held(siteId: string): HeldChange[] {
    const site = mock.site(siteId);
    const seen = new Map<string, HeldChange>();
    for (const release of listOf(siteId).filter((item) => item.state === "scheduled" || item.state === "publishing")) {
      for (const file of release.files) {
        if (seen.has(file.path)) continue;
        const now = site.read(file.path);
        const changed = file.status === "deleted" ? now !== null : !now?.equals(Buffer.from(file.contentBase64 ?? "", "base64"));
        seen.set(file.path, { path: file.path, releaseId: release.id, scheduledAt: release.scheduledAt, ...(release.timezone ? { timezone: release.timezone } : {}), changed, ...(file.status === "deleted" ? { deleted: true as const } : {}) });
      }
    }
    return [...seen.values()];
  }

  function upsert(siteId: string, item: ScheduledRelease): ScheduledRelease {
    const list = bySite.get(siteId) ?? [];
    const index = list.findIndex((existing) => existing.id === item.id);
    if (index >= 0) list[index] = item;
    else list.push(item);
    bySite.set(siteId, list);
    return item;
  }

  /** Hold the post's file as it is now. Its media is read when the release fires, as in the engine. */
  function scheduleEntry(siteId: string, input: MockEntrySchedule): ScheduledRelease {
    const site = mock.site(siteId);
    const ms = Date.parse(input.scheduledAt);
    if (!Number.isFinite(ms) || ms <= Date.now() + 30_000) throw new MockError("invalid", "Choose a publish time in the future.");
    const snapshot = (entry: string): ScheduledFileSnapshot => {
      const change = site.changes().files.find((file) => file.path === entry);
      if (!change) throw new MockError("conflict", "Nothing in this post is waiting to be published.");
      const bytes = site.read(entry);
      return change.status === "deleted" || bytes === null
        ? { path: entry, status: "deleted", summary: change.summary }
        : { path: entry, status: change.status === "added" ? "added" : "modified", summary: change.summary, contentBase64: bytes.toString("base64") };
    };
    const ofRelease = (item: { entry: string; title: string; version: string; media: string[] }) => ({ path: item.entry, title: item.title, version: item.version, media: item.media.map((path) => ({ path, sha256: "" })) });
    return upsert(site.id, {
      id: `sched-${Math.random().toString(36).slice(2, 10)}`,
      siteId: site.id,
      createdAt: new Date().toISOString(),
      scheduledAt: new Date(ms).toISOString(),
      ...(input.timezone ? { timezone: input.timezone } : {}),
      message: input.message,
      author: mock.settings.author,
      deployAfterPublish: input.deployAfterPublish ?? true,
      state: "scheduled",
      files: [input.entry, ...(input.together ?? []).map((item) => item.entry)].map(snapshot),
      entry: ofRelease(input),
      ...(input.together ? { together: input.together.map(ofRelease) } : {}),
    });
  }

  const handlers: Pick<Handlers, ScheduleRouteKey> = {
    "GET /api/sites/:siteId/schedules": ({ params }) => {
      mock.site(params.siteId);
      return { items: listOf(params.siteId) };
    },

    "POST /api/sites/:siteId/schedules": ({ params, body }) => {
      const site = mock.site(params.siteId);
      const ms = Date.parse(body.scheduledAt);
      if (!Number.isFinite(ms) || ms <= Date.now() + 30_000) {
        throw new MockError("invalid", "Choose a publish time in the future.");
      }
      const holding = new Set(held(site.id).map((file) => file.path));
      const wanted = body.paths?.length ? new Set(body.paths) : null;
      const selected = site.changes().files.filter((file) => !holding.has(file.path) && (!wanted || wanted.has(file.path)));
      if (selected.length === 0) {
        throw new MockError("invalid", "There are no pending changes selected to schedule.");
      }
      const files: ScheduledFileSnapshot[] = selected.map((file) => {
        if (file.status === "deleted") return { path: file.path, status: "deleted", summary: file.summary };
        const bytes = site.read(file.path) ?? Buffer.alloc(0);
        return {
          path: file.path,
          status: file.status === "added" ? "added" : "modified",
          summary: file.summary,
          contentBase64: bytes.toString("base64"),
        };
      });
      const schedule: ScheduledRelease = {
        id: `sched-${Math.random().toString(36).slice(2, 10)}`,
        siteId: site.id,
        createdAt: new Date().toISOString(),
        scheduledAt: new Date(ms).toISOString(),
        ...(body.timezone ? { timezone: body.timezone } : {}),
        message: body.message?.trim() || (selected.length === 1 ? selected[0]!.summary || `Update ${selected[0]!.path}` : `Scheduled update (${selected.length} files)`),
        author: mock.settings.author,
        deployAfterPublish: body.deployAfterPublish ?? true,
        state: "scheduled",
        files,
      };
      upsert(site.id, schedule);
      return schedule;
    },

    "PATCH /api/sites/:siteId/schedules/:scheduleId": ({ params, body }) => {
      mock.site(params.siteId);
      const existing = (bySite.get(params.siteId) ?? []).find((item) => item.id === params.scheduleId);
      if (!existing) throw new MockError("not-found", "That scheduled release doesn’t exist.");
      if (existing.state !== "scheduled" && existing.state !== "failed") {
        throw new MockError("invalid", "Only upcoming or failed scheduled releases can be rescheduled.");
      }
      let nextScheduledAt = existing.scheduledAt;
      if (body.scheduledAt !== undefined) {
        const ms = Date.parse(body.scheduledAt);
        if (!Number.isFinite(ms) || ms <= Date.now() + 30_000) {
          throw new MockError("invalid", "Choose a publish time in the future.");
        }
        nextScheduledAt = new Date(ms).toISOString();
      }
      const next: ScheduledRelease = {
        ...existing,
        scheduledAt: nextScheduledAt,
        ...(body.timezone !== undefined ? { timezone: body.timezone || undefined } : {}),
        ...(body.message?.trim() ? { message: body.message.trim() } : {}),
        ...(body.deployAfterPublish !== undefined ? { deployAfterPublish: body.deployAfterPublish } : {}),
        state: "scheduled",
        error: undefined,
      };
      return upsert(params.siteId, next);
    },

    "POST /api/sites/:siteId/schedules/:scheduleId/run": ({ params }) => {
      const site = mock.site(params.siteId);
      const existing = (bySite.get(params.siteId) ?? []).find((item) => item.id === params.scheduleId);
      if (!existing) throw new MockError("not-found", "That scheduled release doesn’t exist.");
      if (existing.state === "published") return existing;
      if (existing.state === "cancelled") throw new MockError("invalid", "That scheduled release was cancelled.");
      // Edits made since it was scheduled wait in Proof again; a file still at the published version is brought up to the release.
      const later = existing.files.map((file) => ({ path: file.path, bytes: site.read(file.path), published: site.read(file.path, "base") }));
      for (const file of existing.files) {
        if (file.status === "deleted") site.write(file.path, null);
        else site.write(file.path, Buffer.from(file.contentBase64 ?? "", "base64"));
      }
      // A post's release takes the new media its text uses along, from the working copy.
      const paths = [...new Set([...existing.files.map((file) => file.path), ...[existing.entry, ...(existing.together ?? [])].flatMap((post) => post?.media.map((file) => file.path) ?? [])])];
      const result = site.publish({ message: existing.message, paths }, existing.author);
      for (const file of later) {
        const same = file.bytes === null ? file.published === null : file.published !== null && file.bytes.equals(file.published);
        if (!same) site.write(file.path, file.bytes);
      }
      const done: ScheduledRelease = {
        ...existing,
        state: "published",
        publishedAt: new Date().toISOString(),
        ...(result.commit ? { commit: result.commit } : {}),
      };
      upsert(site.id, done);
      mock.changed(site.id, paths, "publish");
      mock.emit({ type: "site.updated", siteId: site.id });
      return done;
    },

    "POST /api/sites/:siteId/schedules/:scheduleId/cancel": ({ params }) => {
      const site = mock.site(params.siteId);
      const existing = (bySite.get(params.siteId) ?? []).find((item) => item.id === params.scheduleId);
      if (!existing) throw new MockError("not-found", "That scheduled release doesn’t exist.");
      if (existing.state === "published") throw new MockError("invalid", "That scheduled release has already been published.");
      return upsert(site.id, { ...existing, state: "cancelled" });
    },

    "POST /api/sites/:siteId/schedules/workflow": ({ params, body }) => {
      const site = mock.site(params.siteId);
      const path = ".github/workflows/galley-schedule.yml";
      const cron = body.cron?.trim() || "0 * * * *";
      const existed = site.read(path) !== null;
      site.write(
        path,
        Buffer.from(`name: Scheduled publish\n\non:\n  schedule:\n    - cron: '${cron}'\n  workflow_dispatch:\n`, "utf8"),
      );
      mock.changed(site.id, [path], "user");
      return { path, cron, created: !existed };
    },
  };

  return { handlers, held, scheduleEntry };
}
