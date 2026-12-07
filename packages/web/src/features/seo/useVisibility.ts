import { useCallback, useEffect, useRef, useState } from "react";
import { useIntl } from "react-intl";
import type { Finding } from "@galley/core/seo/types";
import { api } from "@/lib/api";
import { useServerEvent } from "@/lib/events";
import { useQuery } from "@/lib/query";
import { notify } from "@/lib/stores/toasts";
import { useMay } from "@/lib/may";

export const visibilityKeys = {
  site: (siteId: string) => ["site", siteId, "visibility"] as const,
  entry: (siteId: string, path: string) => ["site", siteId, "visibility", "entry", path] as const,
  crawlers: (siteId: string) => ["site", siteId, "visibility", "crawlers"] as const,
  intelligence: (siteId: string) => ["site", siteId, "visibility", "intelligence"] as const,
};

/** Refetch after the site's content changes, once things have settled. */
export function useRefetchOnChange(siteId: string, refetch: () => unknown, delay = 900): void {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useServerEvent("changes.updated", (event) => {
    if (event.siteId !== siteId) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void refetch(), delay);
  });
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
}

export function useSiteAudit(siteId: string) {
  const query = useQuery(visibilityKeys.site(siteId), () => api("GET /api/sites/:siteId/visibility", { params: { siteId }, query: {} }), { enabled: Boolean(siteId) });

  useRefetchOnChange(siteId, query.refetch);
  return query;
}

export function useSearchIntelligence(siteId: string) {
  return useQuery(visibilityKeys.intelligence(siteId), () => api("GET /api/sites/:siteId/visibility/intelligence", { params: { siteId } }), {
    enabled: Boolean(siteId),
  });
}

/** Applies findings' fixes as ordinary edits, with an Undo in the toast. */
export function useFixes(siteId: string, after: () => unknown) {
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  const intl = useIntl();
  const mayPublish = useMay()("POST /api/sites/:siteId/publish");

  const fix = useCallback(
    async (findings: Finding[]) => {
      const ids = findings.map((item) => item.id);

      setBusy(new Set(ids));
      try {
        const result = await api("POST /api/sites/:siteId/visibility/fix", { params: { siteId }, body: { ids } });
        const applied = result.applied.length;

        if (applied) {
          notify({
            tone: "success",
            // i18n: Toast title after Search & AI fixed findings. {count} is how many fixes were made.
            title: intl.formatMessage({ id: "htant3xi", defaultMessage: "{count, plural, one {Fixed} other {# fixes made}}" }, { count: applied }),
            body: intl.formatMessage(
              /* i18n: Toast after Search & AI fixed findings. {count} is how many changes; {publisher} is “you”
                 for someone who may publish, else “other” (only an editor or owner, roles, may publish). Proof is
                 the screen of changes waiting to be published. Glossary term. */
              {
                id: "wrea4kck",
                defaultMessage:
                  "{count, plural, one {The change is waiting in Proof.} other {The changes are waiting in Proof.}} Nothing is live until {publisher, select, you {you publish} other {an editor or owner publishes}}.",
              },
              { count: applied, publisher: mayPublish ? "you" : "other" },
            ),
            // Like the app's other Undo notices: it leaves by itself (held while pointed at), rather than staying over the panels until closed.
            duration: 10000,
            ...(result.undoId
              ? {
                  action: {
                    // i18n: Button on the toast after Search & AI fixed findings: puts the pages back as they were.
                    label: intl.formatMessage({ id: "eiduz9bv", defaultMessage: "Undo" }),
                    onClick: () => {
                      void api("POST /api/sites/:siteId/visibility/undo", { params: { siteId }, body: { undoId: result.undoId! } }).then((undone) => {
                        // A page changed again since the fix isn't put back whole: say so, rather than let "Undo" read as done.
                        if (undone.left.length) {
                          notify({
                            tone: "warning",
                            // i18n: Toast title after Undo of a Search & AI fix, when some pages couldn't be put back. {count} is how many pages.
                            title: intl.formatMessage({ id: "o47lhq0v", defaultMessage: "{count, plural, one {# page was left as it is} other {# pages were left as they are}}" }, { count: undone.left.length }),
                            body: intl.formatMessage(
                              // i18n: Toast after Undo of a Search & AI fix, when some pages couldn't be put back. {count} is how many pages. Proof is the screen of changes waiting to be published. Glossary term.
                              { id: "cnsl0gmj", defaultMessage: "{count, plural, one {It was changed again after the fix, so the fix is still there. Check it in Proof.} other {They were changed again after the fix, so the fix is still there. Check them in Proof.}}" },
                              { count: undone.left.length },
                            ),
                          });
                        }
                        return after();
                      });
                    },
                  },
                }
              : {}),
          });
        }
        if (result.refused.length) {
          notify({
            tone: "warning",
            // i18n: Toast title when Search & AI couldn't make some of the fixes asked for. {count} is how many. The toast's text is the reason, from the server.
            title: intl.formatMessage({ id: "h6d346cs", defaultMessage: "{count, plural, one {One couldn't be fixed} other {# couldn't be fixed}}" }, { count: result.refused.length }),
            body: result.refused[0]!.reason,
          });
        }
        await after();
      } catch (error) {
        notify({
          tone: "danger",
          // i18n: Toast title when a Search & AI fix failed. The toast's text is the error, from the server.
          title: intl.formatMessage({ id: "fg7ab2uc", defaultMessage: "Couldn't make the fix" }),
          body: error instanceof Error ? error.message : String(error),
        });
      } finally {
        setBusy(new Set());
      }
    },
    [siteId, after, mayPublish, intl],
  );
  return { fix, busy };
}
