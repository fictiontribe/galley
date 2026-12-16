/**
 * Server events → store updates and cache invalidations. Started once at
 * boot. This is the only place that decides which data an event makes stale.
 */
import { useMeta } from "./stores/meta";
import { coalesceBy } from "./coalesce";
import { connectEvents, onReconnect, subscribe } from "./events";
import { currentIntl } from "./intl";
import { invalidate } from "./query";
import { useChanges } from "./stores/changes";
import { useJobs } from "./stores/jobs";
import { usePreview } from "./stores/preview";
import { useSite } from "./stores/site";
import { useSites } from "./stores/sites";
import { notify } from "./stores/toasts";

/** Cache keys used across screens. Keep them here so invalidation stays in one place. */
export const keys = {
  settings: () => ["settings"] as const,
  usage: () => ["usage"] as const,
  starters: () => ["starters"] as const,
  site: (siteId: string) => ["site", siteId] as const,
  entries: (siteId: string, collection: string) => ["site", siteId, "entries", collection] as const,
  entry: (siteId: string, path: string) => ["site", siteId, "entry", path] as const,
  search: (siteId: string, q: string) => ["site", siteId, "search", q] as const,
  media: (siteId: string) => ["site", siteId, "media"] as const,
  history: (siteId: string, limit?: number) => ["site", siteId, "history", limit ?? null] as const,
  schedules: (siteId: string) => ["site", siteId, "schedules"] as const,
  git: (siteId: string) => ["site", siteId, "git"] as const,
  config: (siteId: string) => ["site", siteId, "config"] as const,
  threads: (siteId: string) => ["site", siteId, "threads"] as const,
  thread: (siteId: string, threadId: string) => ["site", siteId, "threads", threadId] as const,
  fsList: (path: string) => ["fs", path] as const,
  // Plugins: one "plugins" / "catalog" prefix each, so `plugins.updated` refreshes the app's and every site's at once.
  plugins: (siteId?: string) => (siteId ? (["plugins", "site", siteId] as const) : (["plugins", "app"] as const)),
  catalog: (siteId?: string) => (siteId ? (["catalog", "site", siteId] as const) : (["catalog", "app"] as const)),
  videoProviders: () => ["videos", "providers"] as const,
  // A hosted install: the Install page and first run.
  install: () => ["install"] as const,
  setup: () => ["install", "setup"] as const,
  // "Host the editor online" (local mode only): under the site's key, so `site.updated` refreshes it.
  editor: (siteId: string) => ["site", siteId, "editor"] as const,
  editorHosts: () => ["editor-hosts"] as const,
  // Themes saved for everyone here and the plugins' (app/look.ts).
  themes: () => ["themes"] as const,
};

let started = false;

/** What the change events of a site since the last settle asked for. */
const pendingChanges = new Map<string, { versions: boolean }>();

/**
 * Every file written is one `changes.updated` event — an import of 159 pages
 * is 159 of them. Acting on each would queue hundreds of identical requests
 * and leave the Proof count trailing for a long time, so a site's events are
 * settled at most once per round trip: everything that arrives while one
 * settle is waiting on the server is handled together by the next.
 */
const settleChanges = coalesceBy(async (siteId: string) => {
  const marks = pendingChanges.get(siteId);
  pendingChanges.delete(siteId);
  if (!marks) return;
  for (const part of ["entries", "entry", "search", "media"] as const) invalidate(["site", siteId, part]);
  const waits: Promise<void>[] = [useSites.getState().load()];
  if (useChanges.getState().siteId === siteId) waits.push(useChanges.getState().refresh());
  if (marks.versions) {
    invalidate(["site", siteId, "history"]);
    invalidate(["site", siteId, "schedules"]);
    invalidate(["site", siteId, "git"]);
    if (useSite.getState().siteId === siteId) waits.push(useSite.getState().refresh());
  }
  await Promise.all(waits);
});

export function startSync(): void {
  if (started) return;
  started = true;

  subscribe("changes.updated", (event) => {
    const marks = pendingChanges.get(event.siteId) ?? { versions: false };
    if (event.origin === "publish" || event.origin === "undo" || event.origin === "external") marks.versions = true;
    pendingChanges.set(event.siteId, marks);
    void settleChanges(event.siteId);
  });

  // A scheduled release was made or changed state, here or by the server's scheduler on its own. What it holds leaves or joins Proof's list.
  subscribe("schedules.updated", (event) => {
    invalidate(keys.schedules(event.siteId));
    if (useChanges.getState().siteId === event.siteId) void useChanges.getState().refresh();
  });

  subscribe("site.updated", (event) => {
    if (useSite.getState().siteId === event.siteId) void useSite.getState().refresh();
    invalidate(["site", event.siteId]);
  });

  // A look found something different, or the hosted editor brought newer versions in by itself: the files that changed come as changes.updated.
  subscribe("repository.checked", (event) => {
    invalidate(keys.git(event.siteId));
    if (useSite.getState().siteId !== event.siteId) return;
    void useSite.getState().refresh();
    if (event.brought > 0) {
      const intl = currentIntl();
      notify({
        tone: "neutral",
        // i18n: Toast title on a hosted editor that took in versions of the site published elsewhere (its repository). Version is a glossary term.
        title: intl.formatMessage({ id: "d4l355u3", defaultMessage: "Newer versions brought in" }),
        body: intl.formatMessage(
          // i18n: Toast under “Newer versions brought in”: how many versions from the site's repository the editor took in.
          { id: "hqqmcs9o", defaultMessage: "{count, plural, one {# newer version from the repository was brought in.} other {# newer versions from the repository were brought in.}}" },
          { count: event.brought },
        ),
      });
    }
  });

  subscribe("sites.updated", () => {
    void useSites.getState().load();
  });

  subscribe("preview.status", (event) => {
    usePreview.getState().set(event.siteId, event.status);
  });

  subscribe("job", (event) => {
    useJobs.getState().upsert(event.job);
    if (event.job.state === "done") void useSites.getState().load();
    // A move of the site's files ended (well or not): the library, and how the move ended, are read again.
    if (event.job.kind === "media" && event.job.state !== "running" && event.job.siteId) invalidate(keys.media(event.job.siteId));
  });

  // A plugin was turned on or off, saved or failed: what it adds (providers, catalogues, keys) may have changed.
  subscribe("plugins.updated", () => {
    for (const prefix of [["plugins"], ["catalog"], ["videos"], ["images"], keys.settings()] as const) invalidate(prefix);
  });

  // A theme was saved or deleted for everyone, or the default changed: the lists and the default theme (on /api/meta).
  subscribe("themes.updated", () => {
    invalidate(keys.themes());
    invalidate(keys.settings());
    void useMeta.getState().load();
  });

  // This account has as many windows of the editor open as it may: said once, in the server's words. The window keeps asking.
  subscribe("stream.limit", (event) => {
    notify({
      tone: "warning",
      // i18n: Toast title when this browser window stops receiving changes as they happen, because the account has too many windows open; the body is the server's explanation.
      title: currentIntl().formatMessage({ id: "x4mh954p", defaultMessage: "Live updates are paused in this window" }),
      body: event.message,
    });
  });

  onReconnect(() => {
    void useSites.getState().load();
    void useSite.getState().refresh();
    void useChanges.getState().refresh();
    invalidate([]);
  });

  connectEvents();
}
